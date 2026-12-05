// @ts-check

export const districtReplayRules = Object.freeze({
  channel: 'forzero-district-replay-v1',
  sampleIntervalMs: 125,
  chaseSampleIntervalMs: 175,
  chaseRulesRevision: 'online-chase-v1',
  gapThresholdMs: 400,
  maxFrameClockGapMs: 500,
  alignmentToleranceMs: 100,
  maxSamples: 760,
  maxPacketChars: 48_000,
  maxStoredMatches: 12,
  recordingKey: 'forzero-district-replay-recording',
});
