/**
 * Raise request, in the Ops design language (owner, 2026-11-19: "use the same UI as Ops Super Admin for
 * raise request, and make it as per the web app").
 *
 * Flow and rules are the web app's (saas_one TicketCreateModal) and the mobile port's
 * (components/tickets/TicketCreateModal), unchanged:
 *   - no category picker: the person describes the issue, the server's AI classifies it
 *     (a live preview comes from utils/ticketing/classifyTicket while typing);
 *   - property chooser when the caller can raise for several properties;
 *   - @mention of property staff tags (assigns) that person;
 *   - one "before" photo or video, uploaded after the ticket exists;
 *   - Internal switch unless the caller cannot create internal tickets (ticketAccess);
 *   - Mark Critical only for ops / org super admins (canMarkTicketCritical);
 *   - Enhance rewrites the text with AI; Voice dictates (hidden while expo-av is not in the build).
 */
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { View, Text, TextInput, Pressable, ScrollView, Modal, StyleSheet, ActivityIndicator, KeyboardAvoidingView, Platform } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { LinearGradient } from 'expo-linear-gradient';
import { Image } from 'expo-image';
import { requireOptionalNativeModule } from 'expo-modules-core';
import { X, ImagePlus, Sparkles, Mic, Square, EyeOff, TriangleAlert, AtSign, Brain, Check, Video, Building2 } from 'lucide-react-native';
import { useAuth } from '@/context';
import { useRouter } from 'expo-router';
import { createTicket, uploadTicketMedia, fetchUsersList } from '@/utils/api/mobileApi';
import MediaCaptureModal, { MediaFile } from '@/components/shared/MediaCaptureModal';
import { cannotCreateInternalTicket, canMarkTicketCritical } from '@/components/tickets/ticketAccess';
import { enhancePrompt } from '@/utils/ai/promptEnhancer';
import { startRecording, stopRecording, transcribeAudio } from '@/utils/ai/voiceTranscription';
import { compressImage } from '@/utils/mediaUtils';
import { classifyTicket, getSkillGroupDisplayName, getIssueCodeDisplayName, ClassificationResult } from '@/utils/ticketing/classifyTicket';
import { toast } from '@/lib/toast';
import { friendlyError } from '@/lib/errors';
import { OC, OF, OR, TINT, shadowCard } from './theme';
import { FilterChip } from './primitives';

// Same staff the mobile/web form lets you tag.
const MENTION_ROLES = ['property_admin', 'admin', 'manager', 'property_manager', 'facility_manager', 'spoc', 'administrator', 'mst', 'staff', 'security', 'org_super_admin'];

// Same quick-completion chips as the existing form.
function suggestionsFor(text: string): string[] {
  const t = text.toLowerCase();
  if (/\bac\s*$/.test(t)) return ['not cooling', 'water leakage', 'making noise'];
  if (/\bwater\s*$/.test(t)) return ['leaking', 'stagnation', 'pressure low'];
  if (/\blight\s*$/.test(t)) return ['not working', 'flickering', 'broken'];
  if (/\b(lift|elevator)\s*$/.test(t)) return ['stuck', 'not working', 'making noise'];
  if (/\bcleaning\s*$/.test(t)) return ['required', 'not done properly', 'schedule missed'];
  if (/\bdoor\s*$/.test(t)) return ['lock broken', 'making noise', 'access denied'];
  return [];
}

// Voice uses expo-av; its native module is left out of this build (package.json expo.autolinking.exclude).
const VOICE_AVAILABLE = !!requireOptionalNativeModule('ExponentAV');

export default function RaiseRequest({
  visible,
  onClose,
  organizationId,
  properties,
  initialPropertyId,
  onCreated,
}: {
  visible: boolean;
  onClose: () => void;
  organizationId: string;
  properties: { id: string; name: string }[];
  initialPropertyId?: string | null;
  onCreated?: (ticket: any) => void;
}) {
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const { membership } = useAuth() as any;
  const [propertyId, setPropertyId] = useState<string>(initialPropertyId || (properties.length === 1 ? properties[0].id : ''));
  const [description, setDescription] = useState('');
  const [isInternal, setIsInternal] = useState(false);
  const [isCritical, setIsCritical] = useState(false);
  const [media, setMedia] = useState<MediaFile | null>(null);
  const [showMedia, setShowMedia] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const submittingRef = useRef(false);
  /** Figma 07: after a successful submit, show what was created (number + the AI's sorting) before closing. */
  const [created, setCreated] = useState<{ id: string; number: string | null; propertyId: string; ai: ClassificationResult | null; priority: string | null } | null>(null);

  const [classification, setClassification] = useState<ClassificationResult | null>(null);
  const [classifying, setClassifying] = useState(false);
  const classifyTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const [users, setUsers] = useState<{ id: string; full_name: string; role?: string }[]>([]);
  const [mentionQuery, setMentionQuery] = useState<string | null>(null);
  const [tagged, setTagged] = useState<{ id: string; full_name: string } | null>(null);

  const [enhancing, setEnhancing] = useState(false);
  const [recording, setRecording] = useState(false);
  const [transcribing, setTranscribing] = useState(false);
  const [seconds, setSeconds] = useState(0);
  const recTimer = useRef<ReturnType<typeof setInterval> | null>(null);

  useEffect(() => {
    if (visible && initialPropertyId) setPropertyId(initialPropertyId);
  }, [visible, initialPropertyId]);

  const internalBlocked = cannotCreateInternalTicket(membership as any, propertyId);
  const showCritical = canMarkTicketCritical(membership as any);

  // Staff of the chosen property for @mentions.
  useEffect(() => {
    // Tenants / clients never @mention (web TicketCreateModal disables mentions for them).
    if (!visible || !propertyId || internalBlocked) {
      setUsers([]);
      return;
    }
    let cancelled = false;
    fetchUsersList(undefined, propertyId)
      .then((res: any) => {
        if (cancelled || !res?.users) return;
        setUsers(
          res.users
            .map((u: any) => ({ id: u.id, full_name: u.full_name || '', role: u.propertyRole }))
            .filter((u: any) => u.id && u.full_name && u.role && MENTION_ROLES.includes(String(u.role).toLowerCase())),
        );
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [visible, propertyId, internalBlocked]);

  // Live AI preview of the category, as the user types (debounced like the existing form).
  useEffect(() => {
    if (description.trim().length < 5) {
      setClassification(null);
      setClassifying(false);
      return;
    }
    setClassifying(true);
    if (classifyTimer.current) clearTimeout(classifyTimer.current);
    classifyTimer.current = setTimeout(async () => {
      setClassification(await classifyTicket(description));
      setClassifying(false);
    }, 600);
    return () => {
      if (classifyTimer.current) clearTimeout(classifyTimer.current);
    };
  }, [description]);

  const suggestions = useMemo(() => suggestionsFor(description), [description]);
  const mentionMatches = useMemo(
    () => (mentionQuery == null ? [] : users.filter((u) => u.full_name.toLowerCase().includes(mentionQuery.toLowerCase())).slice(0, 5)),
    [users, mentionQuery],
  );

  const onText = (text: string) => {
    setDescription(text);
    const at = text.lastIndexOf('@');
    const q = at >= 0 ? text.slice(at + 1) : null;
    setMentionQuery(!internalBlocked && q != null && !/[\s\n]/.test(q) ? q : null);
  };

  const pickMention = (u: { id: string; full_name: string }) => {
    const at = description.lastIndexOf('@');
    setDescription(`${description.slice(0, at)}@${u.full_name} `);
    setTagged(u);
    setMentionQuery(null);
  };

  const reset = () => {
    setDescription('');
    setIsInternal(false);
    setIsCritical(false);
    setMedia(null);
    setClassification(null);
    setTagged(null);
    setMentionQuery(null);
    setError(null);
    setRecording(false);
    setTranscribing(false);
    setSeconds(0);
    if (recTimer.current) clearInterval(recTimer.current);
  };

  const close = () => {
    if (submittingRef.current) return;
    reset();
    setCreated(null);
    onClose();
  };
  const track = () => {
    const c = created;
    setCreated(null);
    onClose();
    if (c?.id) router.push(`/property/${c.propertyId}/tickets/${c.id}` as any);
  };

  const enhance = async () => {
    if (description.trim().length < 3) return;
    setEnhancing(true);
    try {
      const better = await enhancePrompt(description);
      if (better) setDescription(better);
      else setError('Enhance is not available right now.');
    } finally {
      setEnhancing(false);
    }
  };

  const toggleVoice = async () => {
    if (recording) {
      setRecording(false);
      setTranscribing(true);
      if (recTimer.current) clearInterval(recTimer.current);
      const uri = await stopRecording();
      setSeconds(0);
      const text = uri ? await transcribeAudio(uri) : null;
      setTranscribing(false);
      if (text) setDescription((d) => (d ? `${d} ${text}` : text));
      else setError('Could not understand the recording.');
      return;
    }
    if (await startRecording()) {
      setRecording(true);
      setSeconds(0);
      recTimer.current = setInterval(() => setSeconds((x) => x + 1), 1000);
    } else setError('Microphone permission denied.');
  };

  const submit = async () => {
    if (submittingRef.current) return;
    if (!description.trim()) return setError('Describe the issue first.');
    if (!organizationId || !propertyId) return setError('Choose the property this is for.');
    submittingRef.current = true;
    setSubmitting(true);
    setError(null);
    try {
      const result = await createTicket({
        description: description.trim(),
        title: description.split('\n')[0].slice(0, 80),
        propertyId,
        organizationId,
        isInternal: isInternal && !internalBlocked,
        // Only an explicit "critical" is sent; otherwise the server uses the AI/category priority (as web).
        priority: showCritical && isCritical ? 'critical' : undefined,
        assignedTo: tagged?.id,
      } as any);
      if ((result as any).error) throw new Error((result as any).error);
      const ticket = (result as any).ticket;
      onCreated?.(ticket);
      setCreated({ id: ticket?.id, number: ticket?.ticket_number ?? null, propertyId, ai: classification, priority: ticket?.priority ?? null });

      // Before photo / video uploads in the background once the ticket exists (same as the existing form).
      if (media && ticket?.id) {
        const m = media;
        (async () => {
          try {
            const uri = m.type === 'image' ? await compressImage(m.uri) : m.uri;
            const up: any = await uploadTicketMedia(ticket.id, uri, 'before', m.type);
            if (!up?.success) throw new Error(up?.error || 'Upload failed');
          } catch {
            toast.warning('Attachment not uploaded', `The request was raised, but the ${m.type === 'video' ? 'video' : 'photo'} could not be uploaded. Add it from the request's details.`);
          }
        })();
      }
      reset();
    } catch (e) {
      setError(friendlyError(e, "Couldn't raise the request. Please try again."));
    } finally {
      submittingRef.current = false;
      setSubmitting(false);
    }
  };

  const canSubmit = !!description.trim() && !!propertyId && !submitting;

  return (
    <Modal visible={visible} animationType="slide" onRequestClose={close} statusBarTranslucent>
      <View style={{ flex: 1, backgroundColor: OC.bg }}>
        <LinearGradient colors={[OC.bgTop, OC.bg]} style={StyleSheet.absoluteFill} />
        {created ? (
          <View style={[ok.wrap, { paddingTop: insets.top + 60, paddingBottom: insets.bottom + 20 }]}>
            <View style={ok.ring1}>
              <View style={ok.ring2}>
                <View style={ok.dot}>
                  <Check size={38} color="#fff" strokeWidth={3} />
                </View>
              </View>
            </View>
            <Text style={ok.title}>Request submitted!</Text>
            <Text style={ok.sub}>{created.number ? `${created.number} · the team has been notified` : 'The team has been notified'}</Text>
            {created.ai ? (
              <LinearGradient colors={[OC.heroFrom, OC.heroTo]} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={ok.card}>
                <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                    <Sparkles size={15} color="#fff" />
                    <Text style={ok.cardLabel}>Sorted by AI</Text>
                  </View>
                  {/* Web stores confidence as high / medium / low, not a percentage. */}
                  <View style={ok.conf}>
                    <Text style={ok.confText}>{String(created.ai.confidence || 'low').replace(/^./, (c) => c.toUpperCase())} confidence</Text>
                  </View>
                </View>
                <Text style={ok.cat}>{getIssueCodeDisplayName(created.ai.issue_code) || 'General'}</Text>
                <Text style={ok.cardLabel}>{getSkillGroupDisplayName(created.ai.skill_group)} team will pick this up</Text>
                <View style={ok.cells}>
                  <View style={ok.cell}>
                    <Text style={ok.cellLabel}>Priority</Text>
                    <Text style={[ok.cellValue, { color: OC.heroYellow }]}>{String(created.priority || created.ai.priority || 'medium').replace(/^./, (c) => c.toUpperCase())}</Text>
                  </View>
                  <View style={ok.cell}>
                    <Text style={ok.cellLabel}>Status</Text>
                    <Text style={ok.cellValue}>Open</Text>
                  </View>
                </View>
              </LinearGradient>
            ) : null}
            <View style={{ flex: 1 }} />
            <View style={ok.btns}>
              <Pressable onPress={() => setCreated(null)} style={[ok.btn, ok.btnGhost]}>
                <Text style={[ok.btnText, { color: OC.text }]}>Raise another</Text>
              </Pressable>
              <Pressable onPress={track} style={ok.btn}>
                <Text style={ok.btnText}>Track request</Text>
              </Pressable>
            </View>
          </View>
        ) : (
        <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={{ flex: 1 }}>
          <ScrollView
            contentContainerStyle={{ paddingTop: insets.top + 12, paddingHorizontal: 20, paddingBottom: 24, gap: 16 }}
            keyboardShouldPersistTaps="handled"
            showsVerticalScrollIndicator={false}
          >
            {/* Header */}
            <View style={s.head}>
              <Pressable onPress={close} style={s.round} accessibilityLabel="Close">
                <X size={20} color={OC.text} />
              </Pressable>
              <View style={{ flex: 1, marginLeft: 12 }}>
                <Text style={s.title}>Raise request</Text>
                <Text style={s.subtitle}>Describe the issue · AI sorts the category</Text>
              </View>
            </View>

            {/* Property */}
            {properties.length > 1 ? (
              <View>
                <Text style={s.label}>Property</Text>
                <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginHorizontal: -20 }} contentContainerStyle={{ paddingHorizontal: 20 }}>
                  {properties.map((p) => (
                    <FilterChip key={p.id} label={p.name} icon={propertyId === p.id ? Building2 : undefined} active={propertyId === p.id} onPress={() => setPropertyId(p.id)} />
                  ))}
                </ScrollView>
              </View>
            ) : null}

            {/* Description */}
            <View>
              <Text style={s.label}>What's the issue?</Text>
              <View style={s.card}>
                <TextInput
                  value={description}
                  onChangeText={onText}
                  placeholder={'Describe it in your own words…\ne.g. Water leaking from the AC on the 2nd floor'}
                  placeholderTextColor={OC.textSoft}
                  multiline
                  textAlignVertical="top"
                  style={s.input}
                />

                {suggestions.length ? (
                  <ScrollView horizontal showsHorizontalScrollIndicator={false} keyboardShouldPersistTaps="always" contentContainerStyle={{ gap: 8 }}>
                    {suggestions.map((x) => (
                      <Pressable key={x} onPress={() => setDescription((d) => `${d.trimEnd()} ${x} `)} style={s.suggest}>
                        <Text style={s.suggestText}>{x}</Text>
                      </Pressable>
                    ))}
                  </ScrollView>
                ) : null}

                {mentionQuery != null && mentionMatches.length ? (
                  <View style={s.mentions}>
                    {mentionMatches.map((u) => (
                      <Pressable key={u.id} onPress={() => pickMention(u)} style={({ pressed }) => [s.mentionRow, pressed && { backgroundColor: OC.hairline }]}>
                        <View style={s.avatar}>
                          <Text style={s.avatarText}>{u.full_name.split(' ').map((w) => w[0]).join('').slice(0, 2).toUpperCase()}</Text>
                        </View>
                        <View style={{ marginLeft: 10 }}>
                          <Text style={s.mentionName}>{u.full_name}</Text>
                          <Text style={s.mentionRole}>{String(u.role || '').replace(/_/g, ' ')}</Text>
                        </View>
                      </Pressable>
                    ))}
                  </View>
                ) : null}

                {tagged ? (
                  <View style={s.tagged}>
                    <AtSign size={13} color={OC.primaryDark} />
                    <Text style={s.taggedText}>Assigned to {tagged.full_name}</Text>
                    <Pressable
                      hitSlop={8}
                      onPress={() => {
                        setDescription((d) => d.replace(`@${tagged.full_name} `, '').replace(`@${tagged.full_name}`, ''));
                        setTagged(null);
                      }}
                    >
                      <X size={14} color={OC.primaryDark} />
                    </Pressable>
                  </View>
                ) : null}

                {media ? (
                  <View style={s.mediaRow}>
                    {media.type === 'image' ? (
                      <Image source={{ uri: media.uri }} style={s.thumb} contentFit="cover" />
                    ) : (
                      <View style={[s.thumb, { alignItems: 'center', justifyContent: 'center', backgroundColor: TINT.blue.bg }]}>
                        <Video size={20} color={TINT.blue.fg} />
                      </View>
                    )}
                    <View style={{ flex: 1, marginLeft: 10 }}>
                      <Text style={s.mentionName}>Before {media.type === 'video' ? 'video' : 'photo'} added</Text>
                      <Text style={s.mentionRole}>Uploads after the request is raised</Text>
                    </View>
                    <Pressable hitSlop={8} onPress={() => setMedia(null)} accessibilityLabel="Remove attachment">
                      <X size={16} color={OC.textMuted} />
                    </Pressable>
                  </View>
                ) : null}

                {recording || transcribing ? (
                  <View style={s.listening}>
                    {transcribing ? <ActivityIndicator size="small" color={OC.primary} /> : <Mic size={14} color={OC.error} />}
                    <Text style={[s.mentionRole, { color: transcribing ? OC.primaryDark : OC.errorText }]}>
                      {transcribing ? 'Turning your voice into text…' : `Listening… ${seconds}s`}
                    </Text>
                  </View>
                ) : null}

                <View style={s.tools}>
                  <ToolPill icon={ImagePlus} label="Photo" onPress={() => setShowMedia(true)} />
                  <ToolPill icon={Sparkles} label="Enhance" busy={enhancing} disabled={description.trim().length < 3} onPress={enhance} />
                  {VOICE_AVAILABLE ? (
                    <ToolPill icon={recording ? Square : Mic} label={recording ? `${seconds}s` : 'Voice'} active={recording} busy={transcribing} onPress={toggleVoice} />
                  ) : null}
                </View>
              </View>
            </View>

            {/* AI classification preview */}
            {description.trim().length >= 5 && (classifying || classification) ? (
              <View style={[s.card, { flexDirection: 'row', alignItems: 'center' }]}>
                <View style={[s.iconBox, { backgroundColor: TINT.purple.bg }]}>
                  <Brain size={18} color={TINT.purple.fg} />
                </View>
                <View style={{ flex: 1, marginLeft: 12 }}>
                  <Text style={s.rowTitle}>AI category</Text>
                  {classifying || !classification ? (
                    <Text style={s.rowSub}>Reading your description…</Text>
                  ) : (
                    <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 6 }}>
                      <Pill text={getSkillGroupDisplayName(classification.skill_group)} bg={TINT.slate.bg} fg={OC.primaryDark} />
                      <Pill text={getIssueCodeDisplayName(classification.issue_code)} bg="#F1F5F9" fg={OC.text} />
                      <Pill
                        text={classification.confidence === 'high' ? 'Sure' : 'Unsure'}
                        bg={classification.confidence === 'high' ? '#D1FAE5' : '#FEF3C7'}
                        fg={classification.confidence === 'high' ? OC.successText : OC.warningText}
                      />
                    </View>
                  )}
                </View>
                {classifying ? <ActivityIndicator size="small" color={OC.primary} /> : null}
              </View>
            ) : null}

            {/* Switches */}
            {!internalBlocked || showCritical ? (
              <View style={[s.card, { padding: 0 }]}>
                {!internalBlocked ? (
                  <SwitchRow icon={EyeOff} tint="amber" title="Internal ticket" sub="Not visible to tenants" value={isInternal} onChange={setIsInternal} color={OC.warning} />
                ) : null}
                {!internalBlocked && showCritical ? <View style={s.sep} /> : null}
                {showCritical ? (
                  <SwitchRow icon={TriangleAlert} tint="red" title="Mark as critical" sub="Needs immediate action · alerts the response team" value={isCritical} onChange={setIsCritical} color={OC.error} />
                ) : null}
              </View>
            ) : null}

            {error ? (
              <View style={s.error}>
                <TriangleAlert size={16} color={OC.errorText} />
                <Text style={s.errorText}>{error}</Text>
              </View>
            ) : null}
          </ScrollView>

          {/* Primary action */}
          <View style={[s.footer, { paddingBottom: Math.max(insets.bottom, 12) + 8 }]}>
            <Pressable onPress={submit} disabled={!canSubmit} style={[s.primary, !canSubmit && { opacity: 0.45 }]} accessibilityRole="button">
              {submitting ? <ActivityIndicator color="#fff" /> : <Text style={s.primaryText}>{isCritical ? 'Raise critical request' : 'Raise request'}</Text>}
            </Pressable>
          </View>
        </KeyboardAvoidingView>
        )}

        <MediaCaptureModal isOpen={showMedia} onClose={() => setShowMedia(false)} onCapture={setMedia} title="Add a before photo or video" />
      </View>
    </Modal>
  );
}

function ToolPill({ icon: Icon, label, onPress, busy, disabled, active }: { icon: any; label: string; onPress: () => void; busy?: boolean; disabled?: boolean; active?: boolean }) {
  return (
    <Pressable onPress={onPress} disabled={disabled || busy} style={[s.pill, active && { backgroundColor: '#FDECEC', borderColor: '#FECACA' }, (disabled || busy) && { opacity: 0.5 }]}>
      {busy ? <ActivityIndicator size="small" color={OC.primaryDark} /> : <Icon size={15} color={active ? OC.errorText : OC.primaryDark} />}
      <Text style={[s.pillText, active && { color: OC.errorText }]}>{label}</Text>
    </Pressable>
  );
}

function Pill({ text, bg, fg }: { text: string; bg: string; fg: string }) {
  return (
    <View style={{ backgroundColor: bg, borderRadius: OR.pill, paddingHorizontal: 10, paddingVertical: 4 }}>
      <Text style={{ fontFamily: OF.display, fontSize: 11, color: fg }}>{text}</Text>
    </View>
  );
}

function SwitchRow({ icon: Icon, tint, title, sub, value, onChange, color }: { icon: any; tint: keyof typeof TINT; title: string; sub: string; value: boolean; onChange: (v: boolean) => void; color: string }) {
  return (
    <Pressable onPress={() => onChange(!value)} style={s.switchRow} accessibilityRole="switch" accessibilityState={{ checked: value }}>
      <View style={[s.iconBox, { backgroundColor: TINT[tint].bg }]}>
        <Icon size={18} color={TINT[tint].fg} />
      </View>
      <View style={{ flex: 1, marginLeft: 12 }}>
        <Text style={s.rowTitle}>{title}</Text>
        <Text style={s.rowSub}>{sub}</Text>
      </View>
      <View style={[s.track, value && { backgroundColor: color }]}>
        <View style={[s.knob, value && { transform: [{ translateX: 18 }] }]}>{value ? <Check size={11} color={color} /> : null}</View>
      </View>
    </Pressable>
  );
}

const s = StyleSheet.create({
  head: { flexDirection: 'row', alignItems: 'center' },
  round: { width: 48, height: 48, borderRadius: 24, backgroundColor: '#fff', alignItems: 'center', justifyContent: 'center', ...shadowCard },
  title: { fontFamily: OF.display, fontSize: 21, color: OC.text, lineHeight: 27 },
  subtitle: { fontFamily: OF.body, fontWeight: '600', fontSize: 12.5, color: OC.textMuted },
  label: { fontFamily: OF.display, fontSize: 14, color: OC.text, marginBottom: 10 },
  card: { backgroundColor: '#fff', borderRadius: 22, padding: 14, gap: 12, ...shadowCard },
  input: { minHeight: 130, fontFamily: OF.body, fontSize: 15, color: OC.text, lineHeight: 21, padding: 0 },
  suggest: { backgroundColor: '#EEF2F4', borderRadius: OR.pill, paddingHorizontal: 12, paddingVertical: 6 },
  suggestText: { fontFamily: OF.body, fontWeight: '600', fontSize: 12.5, color: OC.primaryDark },
  mentions: { borderWidth: 1, borderColor: OC.hairline, borderRadius: 16, overflow: 'hidden' },
  mentionRow: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 12, paddingVertical: 10 },
  avatar: { width: 32, height: 32, borderRadius: 16, backgroundColor: '#8FA6AC', alignItems: 'center', justifyContent: 'center' },
  avatarText: { fontFamily: OF.display, fontSize: 11.5, color: '#fff' },
  mentionName: { fontFamily: OF.display, fontSize: 13.5, color: OC.text },
  mentionRole: { fontFamily: OF.body, fontWeight: '600', fontSize: 11.5, color: OC.textMuted, textTransform: 'capitalize' },
  tagged: { flexDirection: 'row', alignItems: 'center', gap: 6, alignSelf: 'flex-start', backgroundColor: TINT.slate.bg, borderRadius: OR.pill, paddingHorizontal: 10, paddingVertical: 5 },
  taggedText: { fontFamily: OF.display, fontSize: 12, color: OC.primaryDark },
  mediaRow: { flexDirection: 'row', alignItems: 'center', backgroundColor: '#F7F9FA', borderRadius: 14, padding: 8 },
  thumb: { width: 46, height: 46, borderRadius: 10 },
  listening: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  tools: { flexDirection: 'row', gap: 8, borderTopWidth: 1, borderTopColor: OC.hairline, paddingTop: 12 },
  pill: { flexDirection: 'row', alignItems: 'center', gap: 6, height: 36, paddingHorizontal: 13, borderRadius: OR.pill, borderWidth: 1, borderColor: OC.border, backgroundColor: '#fff' },
  pillText: { fontFamily: OF.body, fontWeight: '600', fontSize: 13, color: OC.primaryDark },
  iconBox: { width: 40, height: 40, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
  rowTitle: { fontFamily: OF.display, fontSize: 14, color: OC.text },
  rowSub: { fontFamily: OF.body, fontWeight: '600', fontSize: 12, color: OC.textMuted, marginTop: 2 },
  switchRow: { flexDirection: 'row', alignItems: 'center', padding: 14 },
  sep: { height: 1, backgroundColor: OC.hairline, marginHorizontal: 14 },
  track: { width: 44, height: 26, borderRadius: 13, backgroundColor: '#DCE3E8', padding: 3 },
  knob: { width: 20, height: 20, borderRadius: 10, backgroundColor: '#fff', alignItems: 'center', justifyContent: 'center' },
  error: { flexDirection: 'row', alignItems: 'center', gap: 8, backgroundColor: '#FDECEC', borderRadius: 14, padding: 12 },
  errorText: { flex: 1, fontFamily: OF.body, fontWeight: '600', fontSize: 13, color: OC.errorText },
  footer: { paddingHorizontal: 20, paddingTop: 10, backgroundColor: 'rgba(243,246,247,0.96)', borderTopWidth: 1, borderTopColor: OC.hairline },
  primary: { height: 54, borderRadius: 18, backgroundColor: OC.navy, alignItems: 'center', justifyContent: 'center' },
  primaryText: { fontFamily: OF.display, fontSize: 15, color: '#fff' },
});

/** Figma 07 · Request submitted. */
const ok = StyleSheet.create({
  wrap: { flex: 1, alignItems: 'center', paddingHorizontal: 20 },
  ring1: { width: 210, height: 210, borderRadius: 105, backgroundColor: '#E7F8F1', alignItems: 'center', justifyContent: 'center' },
  ring2: { width: 166, height: 166, borderRadius: 83, backgroundColor: '#C9F2DF', alignItems: 'center', justifyContent: 'center' },
  dot: { width: 110, height: 110, borderRadius: 55, backgroundColor: OC.success, alignItems: 'center', justifyContent: 'center' },
  title: { fontFamily: OF.display, fontSize: 26, color: OC.text, marginTop: 28 },
  sub: { fontFamily: OF.body, fontWeight: '600', fontSize: 14, color: OC.textMuted, marginTop: 6, textAlign: 'center' },
  card: { alignSelf: 'stretch', borderRadius: 26, padding: 20, marginTop: 28 },
  cardLabel: { fontFamily: OF.body, fontWeight: '600', fontSize: 13, color: 'rgba(255,255,255,0.72)' },
  conf: { backgroundColor: 'rgba(110,231,183,0.18)', borderRadius: 999, paddingHorizontal: 10, paddingVertical: 4 },
  confText: { fontFamily: OF.display, fontSize: 11.5, color: '#6EE7B7' },
  cat: { fontFamily: OF.display, fontSize: 26, color: '#fff', marginTop: 12 },
  cells: { flexDirection: 'row', gap: 10, marginTop: 16 },
  cell: { flex: 1, borderRadius: 14, padding: 10, backgroundColor: 'rgba(255,255,255,0.08)' },
  cellLabel: { fontFamily: OF.body, fontWeight: '600', fontSize: 11.5, color: 'rgba(255,255,255,0.6)' },
  cellValue: { fontFamily: OF.display, fontSize: 16, color: '#fff', marginTop: 2 },
  btns: { flexDirection: 'row', gap: 12, alignSelf: 'stretch' },
  btn: { flex: 1, height: 56, borderRadius: 18, backgroundColor: OC.navy, alignItems: 'center', justifyContent: 'center' },
  btnGhost: { backgroundColor: '#fff', borderWidth: 1, borderColor: OC.border },
  btnText: { fontFamily: OF.display, fontSize: 15, color: '#fff' },
});
