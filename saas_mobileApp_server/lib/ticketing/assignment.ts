/**
 * Intelligent ticket assignment, ported from the web app's
 * backend/lib/ticketing/assignment.ts (processIntelligentAssignment) so that
 * unassigning from mobile re-routes the ticket exactly like web does:
 * skill pool → checked-in first → @mention → persistent round-robin → any active MST/staff.
 */

/**
 * Owner 2026-11-16 (web 196be13a): the property roles that can be handed a ticket. Soft service supervisors were
 * missing, so soft-service tickets never reached them even once they held the `soft_services` skill.
 */
const ASSIGNABLE_ROLES = ['mst', 'staff', 'soft_service_supervisor'];

/**
 * Roles that only ever receive work in their own skill pool — they are deliberately kept out of the `general`
 * pool, so a technical or plumbing ticket is never round-robined onto a soft service supervisor.
 */
const SKILL_ONLY_ROLES = ['soft_service_supervisor'];

interface AssignmentResult {
  ticketId: string;
  assignedTo: string | null;
  status: string;
  error?: string;
}

interface TicketData {
  id: string;
  property_id: string;
  skill_group_code: string | null;
  title?: string;
  description?: string;
}

interface ResolverStat {
  user_id: string;
  last_assigned_at: string | null;
  is_checked_in: boolean;
  skill_group?: { code: string } | any;
}

export async function processIntelligentAssignment(
  supabase: any,
  tickets: TicketData[],
  propertyId: string,
): Promise<{ summary: any; results: AssignmentResult[] }> {
  const results: AssignmentResult[] = [];

  // 1. Resolver stats for load balancing (last_assigned_at gives persistent round-robin)
  const { data: resolverStats, error: statsError } = await supabase
    .from('resolver_stats')
    .select('user_id, last_assigned_at, is_checked_in, skill_group:skill_groups(code)')
    .eq('property_id', propertyId)
    .eq('is_available', true);
  if (statsError) throw statsError;

  const typedResolverStats: ResolverStat[] = resolverStats || [];

  // 2. Extra skill mappings
  const { data: mstSkills } = await supabase
    .from('mst_skills')
    .select('user_id, skill_code')
    .in('user_id', typedResolverStats.map((rs) => rs.user_id));

  // 2.5 Active MST/staff (role checks and @mention assignment)
  const { data: allMembersInfo } = await supabase
    .from('property_memberships')
    .select('user_id, role, users!inner(full_name)')
    .eq('property_id', propertyId)
    .eq('is_active', true)
    .in('role', ASSIGNABLE_ROLES);

  const userRoleMap: Record<string, string> = {};
  (allMembersInfo || []).forEach((ur: any) => {
    userRoleMap[ur.user_id] = ur.role;
  });

  // 3. Pools (staff with the technical skill can view but are never assigned)
  const mstPools: Record<string, ResolverStat[]> = {
    technical: [],
    plumbing: [],
    soft_services: [],
    vendor: [],
    general: [],
  };

  typedResolverStats.forEach((rs) => {
    const userRole = userRoleMap[rs.user_id];
    const primarySkill = rs.skill_group?.code;
    const extraSkills = mstSkills?.filter((s: any) => s.user_id === rs.user_id).map((s: any) => s.skill_code) || [];
    const allSkills = new Set([primarySkill, ...extraSkills].filter(Boolean));
    if (userRole === 'staff' && allSkills.has('technical')) return;
    allSkills.forEach((skill) => {
      if (mstPools[skill]) mstPools[skill].push(rs);
    });
    // Soft service supervisors stay in their own skill pool only (see SKILL_ONLY_ROLES), so they are not
    // round-robined technical work. Everyone else (except staff technical) is also in general.
    if (SKILL_ONLY_ROLES.includes(userRole)) return;
    mstPools.general.push(rs);
  });

  // 4. Fallback when no resolver stats exist
  let fallbackResolver: string | null = null;
  if (typedResolverStats.length === 0) {
    const { data: fallbackUsers } = await supabase
      .from('property_memberships')
      .select('user_id, role, last_activity_at')
      .eq('property_id', propertyId)
      .eq('is_active', true)
      .in('role', ['mst', 'staff'])
      .order('last_activity_at', { ascending: false })
      .limit(1);
    if (fallbackUsers && fallbackUsers.length > 0) fallbackResolver = fallbackUsers[0].user_id;
  }

  // 5. Assign each ticket
  for (const ticket of tickets) {
    try {
      const poolName = (ticket.skill_group_code || 'general').toLowerCase();
      let pool = mstPools[poolName]?.length > 0 ? mstPools[poolName] : mstPools.general;
      const checkedInPool = pool.filter((p) => p.is_checked_in);
      if (checkedInPool.length > 0) pool = checkedInPool;

      let assignedTo: string | null = null;

      // @mention in title/description wins
      const fullText = `${ticket.title || ''} ${ticket.description || ''}`.toLowerCase();
      if (fullText.includes('@') && allMembersInfo) {
        for (const member of allMembersInfo) {
          const name = (member.users?.full_name || '').toLowerCase();
          if (name) {
            const firstName = name.split(' ')[0];
            if (fullText.includes(`@${name}`) || fullText.includes(`@${firstName}`)) {
              assignedTo = member.user_id;
              break;
            }
          }
        }
      }

      if (!assignedTo) {
        if (pool.length > 0) {
          pool.sort((a, b) => {
            if (!a.last_assigned_at) return -1;
            if (!b.last_assigned_at) return 1;
            return new Date(a.last_assigned_at).getTime() - new Date(b.last_assigned_at).getTime();
          });
          const winner = pool[0];
          assignedTo = winner.user_id;
          winner.last_assigned_at = new Date().toISOString();
        } else if (fallbackResolver) {
          assignedTo = fallbackResolver;
        } else {
          const { data: anyResolver } = await supabase
            .from('property_memberships')
            .select('user_id')
            .eq('property_id', propertyId)
            .eq('is_active', true)
            .in('role', ['mst', 'staff'])
            .limit(1)
            .maybeSingle();
          if (anyResolver) assignedTo = anyResolver.user_id;
        }
      }

      const { error: updateError } = await supabase
        .from('tickets')
        .update({
          status: assignedTo ? 'assigned' : 'open',
          assigned_to: assignedTo,
          assigned_at: assignedTo ? new Date().toISOString() : null,
        })
        .eq('id', ticket.id);
      if (updateError) throw updateError;

      if (assignedTo) {
        await supabase
          .from('resolver_stats')
          .update({ last_assigned_at: new Date().toISOString() })
          .eq('user_id', assignedTo)
          .eq('property_id', propertyId);
        // Ticket push/in-app now come from the DB outbox (web b762d246; Settings -> Notifications -> Tickets matrix), not from this route.
      }

      results.push({ ticketId: ticket.id, assignedTo, status: assignedTo ? 'assigned' : 'open' });
    } catch (err: any) {
      results.push({ ticketId: ticket.id, assignedTo: null, status: 'error', error: err.message });
    }
  }

  return {
    summary: {
      total: results.length,
      assigned: results.filter((r) => r.status === 'assigned').length,
      unassigned: results.filter((r) => r.status === 'open').length,
      errors: results.filter((r) => r.status === 'error').length,
    },
    results,
  };
}
