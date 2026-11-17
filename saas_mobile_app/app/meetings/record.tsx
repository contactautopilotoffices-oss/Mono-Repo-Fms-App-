import React, { useState, useEffect, useRef, useCallback } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  Alert,
  ActivityIndicator,
  Animated,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter, useLocalSearchParams } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { Audio } from 'expo-av';
import * as FileSystem from 'expo-file-system/legacy';
import { activateKeepAwakeAsync, deactivateKeepAwake } from 'expo-keep-awake';
import { useQueryClient } from '@tanstack/react-query';
import { useTheme } from '@/context';
import { haptics } from '@/lib/haptics';
import {
  meetingAssistantService,
  MeetingSpace,
} from '@/services/meetingAssistantService';

function clockTime(totalSeconds: number): string {
  const h = Math.floor(totalSeconds / 3600);
  const m = Math.floor((totalSeconds % 3600) / 60);
  const s = totalSeconds % 60;
  return h
    ? `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`
    : `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

export default function MeetingRecordScreen() {
  const { colors, isDark } = useTheme();
  const router = useRouter();
  const queryClient = useQueryClient();
  const params = useLocalSearchParams<{ id: string; title: string; space?: string }>();

  const meetingId = params.id as string;
  const meetingTitle = params.title || 'Meeting';
  const space = (params.space as MeetingSpace) || 'tech';

  const [isRecording, setIsRecording] = useState(false);
  const [isPaused, setIsPaused] = useState(false);
  const [elapsed, setElapsed] = useState(0);
  const [uploading, setUploading] = useState(false);
  const [uploadProgress, setUploadProgress] = useState('');
  const [currentSegment, setCurrentSegment] = useState(0);

  const recordingRef = useRef<Audio.Recording | null>(null);
  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const meterAnim = useRef(new Animated.Value(0.1)).current;

  // Cleanup on unmount
  useEffect(() => {
    activateKeepAwakeAsync().catch(() => {});
    return () => {
      deactivateKeepAwake().catch(() => {});
      if (timerRef.current) clearInterval(timerRef.current);
      if (recordingRef.current) {
        recordingRef.current.stopAndUnloadAsync().catch(() => {});
      }
    };
  }, []);

  const startRecordingAudio = useCallback(async () => {
    try {
      const permission = await Audio.requestPermissionsAsync();
      if (!permission.granted) {
        Alert.alert('Microphone Access Needed', 'Please allow microphone access to record this meeting.');
        router.back();
        return;
      }

      await Audio.setAudioModeAsync({
        allowsRecordingIOS: true,
        playsInSilentModeIOS: true,
      });

      // Get segment index from server
      const { segment } = await meetingAssistantService.startSegment(meetingId, space);
      setCurrentSegment(segment);

      const recording = new Audio.Recording();
      await recording.prepareToRecordAsync({
        android: {
          extension: '.m4a',
          outputFormat: Audio.AndroidOutputFormat.MPEG_4,
          audioEncoder: Audio.AndroidAudioEncoder.AAC,
          sampleRate: 44100,
          numberOfChannels: 1,
          bitRate: 24000,
        },
        ios: {
          extension: '.m4a',
          audioQuality: Audio.IOSAudioQuality.MEDIUM,
          sampleRate: 44100,
          numberOfChannels: 1,
          bitRate: 24000,
          outputFormat: Audio.IOSOutputFormat.MPEG4AAC,
        },
        web: {
          mimeType: 'audio/webm',
          bitsPerSecond: 24000,
        },
      });

      recording.setOnRecordingStatusUpdate((status) => {
        if (status.isRecording && status.metering !== undefined) {
          // Metering is in dB from -160 to 0
          const normalized = Math.max(0.1, (status.metering + 160) / 160);
          Animated.timing(meterAnim, {
            toValue: normalized,
            duration: 80,
            useNativeDriver: true,
          }).start();
        }
      });

      await recording.startAsync();
      recordingRef.current = recording;
      setIsRecording(true);
      setIsPaused(false);

      timerRef.current = setInterval(() => {
        setElapsed((prev) => prev + 1);
      }, 1000);
    } catch (err) {
      Alert.alert('Recording Error', err instanceof Error ? err.message : 'Could not start recording');
    }
  }, [meetingId, space, meterAnim, router]);

  useEffect(() => {
    startRecordingAudio();
  }, [startRecordingAudio]);

  const togglePause = async () => {
    if (!recordingRef.current) return;
    haptics.tap();
    try {
      if (isPaused) {
        await recordingRef.current.startAsync();
        setIsPaused(false);
        timerRef.current = setInterval(() => {
          setElapsed((prev) => prev + 1);
        }, 1000);
      } else {
        await recordingRef.current.pauseAsync();
        setIsPaused(true);
        if (timerRef.current) clearInterval(timerRef.current);
      }
    } catch (err) {
      console.warn('Failed to toggle pause:', err);
    }
  };

  const uploadCurrentAudio = async (isFinal = false) => {
    if (!recordingRef.current) return;
    try {
      setUploading(true);
      setUploadProgress(isFinal ? 'Finishing and uploading audio...' : 'Uploading audio segment...');

      if (timerRef.current) clearInterval(timerRef.current);
      await recordingRef.current.stopAndUnloadAsync();
      const uri = recordingRef.current.getURI();

      if (!uri) throw new Error('No recorded audio file found.');

      // 1. Get presigned upload URL from mobile server
      const { bucket, path, token } = await meetingAssistantService.uploadUrl(
        meetingId,
        currentSegment,
        0,
        'audio/mp4',
        space
      );

      // 2. Upload file via FileSystem
      const supabaseUrl = process.env.EXPO_PUBLIC_SUPABASE_URL || 'https://xvucakstcmtfoanmgcql.supabase.co';
      const uploadEndpoint = `${supabaseUrl}/storage/v1/object/upload/sign/${bucket}/${path}?token=${token}`;
      const res = await FileSystem.uploadAsync(
        uploadEndpoint,
        uri,
        {
          httpMethod: 'PUT',
          uploadType: FileSystem.FileSystemUploadType.BINARY_CONTENT,
          headers: {
            'Content-Type': 'audio/mp4',
          },
        }
      );

      if (res.status >= 400) {
        console.warn('Upload result status:', res.status, res.body);
      }

      if (isFinal) {
        setUploadProgress('Starting AI speech transcription...');
        await meetingAssistantService.finish(meetingId, space);
        await queryClient.invalidateQueries({ queryKey: ['meetings'] });
        haptics.success();
        router.replace({
          pathname: '/meetings/[id]',
          params: { id: meetingId, space },
        } as any);
      }
    } catch (err) {
      console.warn('Audio upload warning:', err);
      // Attempt finish call anyway so processing proceeds
      if (isFinal) {
        try {
          await meetingAssistantService.finish(meetingId, space);
          await queryClient.invalidateQueries({ queryKey: ['meetings'] });
          router.replace({
            pathname: '/meetings/[id]',
            params: { id: meetingId, space },
          } as any);
        } catch (finishErr) {
          Alert.alert('Upload Error', 'Could not complete meeting upload. Please retry.');
        }
      }
    } finally {
      setUploading(false);
    }
  };

  const handleFinish = () => {
    haptics.tap();
    Alert.alert(
      'Finish Recording?',
      'The audio will be processed with Sarvam / Whisper AI to generate meeting notes and draft tasks.',
      [
        { text: 'Keep Recording', style: 'cancel' },
        {
          text: 'Finish & Transcribe',
          style: 'default',
          onPress: () => uploadCurrentAudio(true),
        },
      ]
    );
  };

  const handleStartOver = () => {
    haptics.tap();
    Alert.alert(
      'Start Over?',
      'This will delete the current recording and start recording fresh. The meeting title and attendee list will stay.',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Start Over',
          style: 'destructive',
          onPress: async () => {
            try {
              if (timerRef.current) clearInterval(timerRef.current);
              if (recordingRef.current) {
                await recordingRef.current.stopAndUnloadAsync().catch(() => {});
              }
              await meetingAssistantService.resetRecording(meetingId, space);
              setElapsed(0);
              await startRecordingAudio();
            } catch (err) {
              Alert.alert('Error', 'Could not reset recording.');
            }
          },
        },
      ]
    );
  };

  return (
    <SafeAreaView style={[styles.safeArea, { backgroundColor: isDark ? '#0F172A' : '#F8FAFC' }]} edges={['top', 'bottom', 'left', 'right']}>
      {/* Header */}
      <View style={styles.header}>
        <TouchableOpacity
          onPress={() => {
            Alert.alert(
              'Leave Recording?',
              'Audio recorded so far will be lost if you leave without finishing.',
              [
                { text: 'Stay', style: 'cancel' },
                { text: 'Leave', style: 'destructive', onPress: () => router.back() },
              ]
            );
          }}
          style={styles.closeBtn}
        >
          <Ionicons name="close" size={22} color="#FFFFFF" />
        </TouchableOpacity>
        <Text style={styles.headerTitle} numberOfLines={1}>
          {meetingTitle}
        </Text>
        <View style={{ width: 36 }} />
      </View>

      <View style={styles.centerContainer}>
        {/* Pulsing Visual Waveform */}
        <Animated.View
          style={[
            styles.micCircle,
            {
              transform: [{ scale: Animated.add(1, Animated.multiply(meterAnim, 0.45)) }],
              backgroundColor: isPaused ? 'rgba(245, 158, 11, 0.2)' : 'rgba(239, 68, 68, 0.2)',
            },
          ]}
        >
          <View
            style={[
              styles.micInnerCircle,
              { backgroundColor: isPaused ? '#F59E0B' : '#EF4444' },
            ]}
          >
            <Ionicons name={isPaused ? 'pause' : 'mic'} size={40} color="#FFFFFF" />
          </View>
        </Animated.View>

        {/* Live Timer */}
        <Text style={styles.timerText}>{clockTime(elapsed)}</Text>
        <Text style={styles.statusLabel}>
          {isPaused ? 'Recording Paused' : 'Listening & Recording in Room...'}
        </Text>

        {uploading && (
          <View style={styles.uploadingBox}>
            <ActivityIndicator size="small" color="#3B82F6" />
            <Text style={styles.uploadingText}>{uploadProgress}</Text>
          </View>
        )}
      </View>

      {/* Control Actions */}
      <View style={styles.controlsRow}>
        {/* Start Over Button */}
        <TouchableOpacity onPress={handleStartOver} style={styles.secondaryBtn} disabled={uploading}>
          <Ionicons name="reload-outline" size={22} color="#94A3B8" />
          <Text style={styles.secondaryBtnText}>Start Over</Text>
        </TouchableOpacity>

        {/* Finish Recording (Big Button) */}
        <TouchableOpacity onPress={handleFinish} style={styles.finishBtn} disabled={uploading}>
          <View style={styles.finishIconSquare} />
          <Text style={styles.finishBtnText}>Finish</Text>
        </TouchableOpacity>

        {/* Pause / Resume Button */}
        <TouchableOpacity onPress={togglePause} style={styles.secondaryBtn} disabled={uploading}>
          <Ionicons name={isPaused ? 'play-outline' : 'pause-outline'} size={22} color="#94A3B8" />
          <Text style={styles.secondaryBtnText}>{isPaused ? 'Resume' : 'Pause'}</Text>
        </TouchableOpacity>
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
    justifyContent: 'space-between',
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingVertical: 12,
  },
  closeBtn: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: 'rgba(255, 255, 255, 0.1)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  headerTitle: {
    fontSize: 16,
    fontWeight: '600',
    color: '#FFFFFF',
    maxWidth: '75%',
  },
  centerContainer: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 24,
  },
  micCircle: {
    width: 140,
    height: 140,
    borderRadius: 70,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 32,
  },
  micInnerCircle: {
    width: 80,
    height: 80,
    borderRadius: 40,
    alignItems: 'center',
    justifyContent: 'center',
  },
  timerText: {
    fontSize: 48,
    fontWeight: '800',
    color: '#FFFFFF',
    fontVariant: ['tabular-nums'],
    letterSpacing: -1,
  },
  statusLabel: {
    fontSize: 14,
    color: '#94A3B8',
    marginTop: 8,
  },
  uploadingBox: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: 'rgba(59, 130, 246, 0.15)',
    paddingHorizontal: 16,
    paddingVertical: 8,
    borderRadius: 20,
    gap: 8,
    marginTop: 20,
  },
  uploadingText: {
    color: '#93C5FD',
    fontSize: 13,
  },
  controlsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-around',
    paddingHorizontal: 24,
    paddingBottom: 36,
  },
  secondaryBtn: {
    alignItems: 'center',
    gap: 6,
    width: 80,
  },
  secondaryBtnText: {
    color: '#94A3B8',
    fontSize: 12,
    fontWeight: '500',
  },
  finishBtn: {
    alignItems: 'center',
    justifyContent: 'center',
    width: 84,
    height: 84,
    borderRadius: 42,
    backgroundColor: '#EF4444',
    gap: 4,
    shadowColor: '#EF4444',
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.4,
    shadowRadius: 12,
    elevation: 8,
  },
  finishIconSquare: {
    width: 22,
    height: 22,
    borderRadius: 4,
    backgroundColor: '#FFFFFF',
  },
  finishBtnText: {
    color: '#FFFFFF',
    fontSize: 12,
    fontWeight: '700',
  },
});
