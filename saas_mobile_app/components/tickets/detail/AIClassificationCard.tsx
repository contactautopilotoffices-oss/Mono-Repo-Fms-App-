/**
 * AI Classification — mobile version of the web ticket header block
 * (app/tickets/[ticketId]/page.tsx "Sleek AI Classification Details"):
 * category, skill group, confidence % and the "Why this category" reasoning
 * (llm_reasoning, else the same keyword-based explanation web builds).
 */
import React from 'react';
import { Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';

type Named = { name?: string | null; code?: string | null } | string | null | undefined;

interface Props {
  ticket: {
    title?: string | null;
    description?: string | null;
    category?: Named;
    skill_group?: Named;
    department?: string | null;
    confidence_score?: number | string | null;
    llm_reasoning?: string | null;
  };
  isDark: boolean;
  textPrimary: string;
  textSecondary: string;
}

const INDIGO = '#6366F1';

function nameOf(v: Named): string | null {
  if (!v) return null;
  if (typeof v === 'string') return v.replace(/_/g, ' ').replace(/\b\w/g, (l) => l.toUpperCase());
  return v.name || v.code || null;
}

/** Web fallback when the ticket has no llm_reasoning. */
function fallbackReasoning(title: string, description: string, skillName: string | null): string {
  const text = `${title || ''} ${description || ''}`.toLowerCase();
  const has = (words: string[]) => words.some((w) => text.includes(w));
  const found: string[] = [];
  if (has(['race box', 'raceway', 'workstation', 'cable', 'wire', 'wiring', 'switch', 'plug', 'power', 'socket'])) {
    found.push('workstation raceway / wiring fixtures');
  }
  if (has(['ac', 'cooling', 'temperature', 'hvac', 'vent', 'blower'])) found.push('HVAC cooling / air flow terms');
  if (has(['leak', 'pipe', 'water', 'flush', 'drain', 'tap', 'dripping'])) found.push('plumbing / water flow indicators');
  if (has(['door', 'lock', 'handle', 'glass', 'chair', 'table', 'drawer', 'falls down', 'broken'])) {
    found.push('physical fixture damage / structural components');
  }
  if (has(['clean', 'spill', 'dust', 'trash', 'stain'])) found.push('housekeeping & cleaning request markers');

  const snippet = found.length > 0
    ? `Triggered by keywords in description (${found.join(', ')})`
    : 'NLP engine evaluated the title & description keywords';
  return `${snippet} and routed to ${skillName || 'technical resolver'} for physical resolution.`;
}

export default function AIClassificationCard({ ticket, isDark, textPrimary, textSecondary }: Props) {
  const categoryName = nameOf(ticket.category) || ticket.department || 'General Issue';
  const skillName = nameOf(ticket.skill_group);
  const reasoning = ticket.llm_reasoning || fallbackReasoning(ticket.title ?? '', ticket.description ?? '', skillName);

  return (
    <View
      style={{
        borderRadius: 16,
        padding: 16,
        borderWidth: 1,
        backgroundColor: isDark ? 'rgba(99,102,241,0.10)' : 'rgba(99,102,241,0.06)',
        borderColor: isDark ? 'rgba(99,102,241,0.30)' : 'rgba(99,102,241,0.20)',
        flexDirection: 'row',
        gap: 10,
      }}
    >
      <Ionicons name="sparkles" size={18} color={INDIGO} style={{ marginTop: 1 }} />
      <View style={{ flex: 1 }}>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', columnGap: 6, rowGap: 4 }}>
          <Text style={{ fontSize: 10, fontWeight: '900', color: INDIGO, textTransform: 'uppercase', letterSpacing: 0.8 }}>
            AI Classification
          </Text>
          {!!ticket.confidence_score && (
            <View
              style={{
                paddingHorizontal: 6,
                paddingVertical: 1,
                borderRadius: 6,
                borderWidth: 1,
                borderColor: 'rgba(99,102,241,0.25)',
                backgroundColor: 'rgba(99,102,241,0.10)',
              }}
            >
              <Text style={{ fontSize: 9, fontWeight: '900', color: INDIGO, textTransform: 'uppercase', letterSpacing: 0.5 }}>
                {ticket.confidence_score}% Confidence
              </Text>
            </View>
          )}
        </View>
        <Text style={{ marginTop: 6, fontSize: 15, fontWeight: '800', color: textPrimary }}>{categoryName}</Text>
        <Text style={{ fontSize: 12, color: textSecondary, marginTop: 2 }}>
          ({skillName || 'Technical'} Skill Group)
        </Text>
        <Text style={{ fontSize: 12, color: textSecondary, marginTop: 8, lineHeight: 18 }}>
          <Text style={{ fontWeight: '800', color: textPrimary }}>Why this category: </Text>
          {reasoning}
        </Text>
      </View>
    </View>
  );
}
