import { describe, expect, it } from 'vitest';
import {
  detectSpeechLanguage,
  transliterateHinglish,
  transliterateWord,
  voicePlan,
} from '../src/engine/tts-text.js';
import { wavWrap } from '../src/server/tts.js';

describe('Hinglish transliteration for Hindi voices', () => {
  it('transliterates family vocabulary correctly', () => {
    expect(transliterateHinglish('golu-molu')).toBe('गोलू-मोलू');
    expect(transliterateHinglish('dabba-nagar')).toBe('डब्बा-नगर');
    expect(transliterateHinglish('mera loket')).toBe('मेरा लोकेट');
  });

  it('handles common Hinglish sentences', () => {
    const out = transliterateHinglish(
      'Arre golu-molu, dabba-nagar mein itna saaman hai, loket tod dega kya?',
    );
    expect(out).toContain('अरे');
    expect(out).toContain('डब्बा-नगर');
    expect(out).toContain('में');
    expect(out).toContain('सामान');
    expect(out).toContain('तोड़');
    expect(out).toContain('क्या');
    expect(out).not.toMatch(/[A-Za-z]/);
  });

  it('keeps English loanwords in Latin', () => {
    const out = transliterateHinglish('Bob, standup ke baad laptop charge karna hai');
    expect(out).toContain('standup');
    expect(out).toContain('laptop');
    expect(out).toContain('के');
    expect(out).toContain('है');
  });

  it('drops final schwa and applies halant in clusters', () => {
    expect(transliterateWord('ram')).toBe('राम');
    expect(transliterateWord('khana')).toBe('खाना');
    expect(transliterateWord('bachcha')).toBe('बच्चा');
  });

  it('passes Devanagari through unchanged', () => {
    expect(transliterateHinglish('गोलू-मोलू, खाना तैयार है।'))
      .toBe('गोलू-मोलू, खाना तैयार है।');
  });
});

describe('speech language detection', () => {
  it('detects Devanagari and Roman Hinglish as Hindi', () => {
    expect(detectSpeechLanguage('खाना तैयार है')).toBe('hi');
    expect(detectSpeechLanguage('Arre, khana ready hai kya?')).toBe('hi');
    expect(detectSpeechLanguage('Mama, mera loket upar gaya!')).toBe('hi');
  });

  it('detects pure English as English', () => {
    expect(detectSpeechLanguage('Bob, the standup moved to ten, can you watch Mike?'))
      .toBe('en');
    expect(detectSpeechLanguage('Good morning, did you sleep well?')).toBe('en');
  });
});

describe('voice plans', () => {
  it('gives Viv and Bob distinct Indian-English neural voices', () => {
    const viv = voicePlan('viv', 'Sweetheart, dinner is ready.');
    const bob = voicePlan('bob', 'I will manage everything today.');
    expect(viv.edgeVoice).toBe('en-IN-NeerjaNeural');
    expect(bob.edgeVoice).toBe('en-IN-PrabhatNeural');
    expect(viv.piperVoice).toBe('female');
    expect(bob.piperVoice).toBe('male');
    expect(viv.language).toBe('en');
    expect(bob.spokenText).toBe('I will manage everything today.');
  });

  it('uses Indian-English voices for English lines', () => {
    expect(voicePlan('viv', 'Good morning, did you sleep well?').edgeVoice)
      .toBe('en-IN-NeerjaNeural');
    expect(voicePlan('bob', 'Good morning, did you sleep well?').edgeVoice)
      .toBe('en-IN-PrabhatNeural');
  });

  it('Mike is pitch-lifted as a toddler and matures with age', () => {
    const toddler = voicePlan('mike', 'Mama, my rocket went up!', 2);
    const teen = voicePlan('mike', 'Mama, my rocket went up!', 13);
    expect(toddler.pitchHz).toBeGreaterThan(35);
    expect(toddler.playbackRate).toBeGreaterThan(1.2);
    expect(teen.pitchHz).toBeLessThanOrEqual(8);
    expect(teen.playbackRate).toBe(1);
  });

  it('mood adjusts prosody', () => {
    const calm = voicePlan('viv', 'Dinner is ready.', 2, 'calm');
    const excited = voicePlan('viv', 'Dinner is ready.', 2, 'excited');
    expect(excited.ratePct).toBeGreaterThan(calm.ratePct);
    expect(excited.pitchHz).toBeGreaterThan(calm.pitchHz);
  });
});

describe('wav wrapping for Piper PCM', () => {
  it('produces a valid WAV header', () => {
    const pcm = Buffer.alloc(4410);
    const wav = wavWrap(pcm, 22050);
    expect(wav.toString('ascii', 0, 4)).toBe('RIFF');
    expect(wav.toString('ascii', 8, 12)).toBe('WAVE');
    expect(wav.readUInt32LE(24)).toBe(22050);
    expect(wav.length).toBe(44 + pcm.length);
  });
});
