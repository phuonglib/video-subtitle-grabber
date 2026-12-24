import test from 'node:test';
import assert from 'node:assert/strict';
import { chooseSource } from '../lib/pick.js';
import { otherVideo } from '../lib/nav.js';
import { guessLang } from '../lib/group.js';
import { chromeLang } from '../lib/settings.js';

const hls = [{ url: 'https://a/1.m3u8', dur: 60 }, { url: 'https://a/2.m3u8', dur: 120 }];
const files = [{ url: 'https://a/f.mp4', dur: 33, format: 'mp4' }];

test('the button downloads the video it sits on', () => {
  assert.equal(chooseSource({ src: 'https://a/x.mp4?t=1', hls, files }).url, 'https://a/x.mp4?t=1');
  assert.equal(chooseSource({ src: 'blob:x', duration: 120.4, hls, files }).url, 'https://a/2.m3u8');
  assert.equal(chooseSource({ src: 'blob:x', duration: 33, hls, files }).type, 'file');
});

test('it never guesses between several videos', () => {
  assert.equal(chooseSource({ src: 'blob:x', duration: 500, hls, files }), null);
  const unknown = [{ url: 'https://a/live.m3u8', dur: 0 }];
  assert.equal(chooseSource({ src: 'blob:x', duration: 0, hls: unknown, videos: 1 }).url, 'https://a/live.m3u8');
  assert.equal(chooseSource({ src: 'blob:x', duration: 0, hls: unknown, videos: 2 }), null);
});

test('YouTube captions of the previous video are ignored', () => {
  const sub = 'https://www.youtube.com/api/timedtext?v=aaa&lang=en&tlang=vi';
  assert.equal(otherVideo(sub, 'https://www.youtube.com/watch?v=bbb'), true);
  assert.equal(otherVideo(sub, 'https://www.youtube.com/watch?v=aaa&t=3'), false);
  assert.equal(otherVideo(sub, 'https://www.youtube.com/shorts/bbb'), true);
  assert.equal(otherVideo('https://cdn/x.vtt?v=1', 'https://site/watch?v=2'), false);
  assert.equal(guessLang(sub), 'vi');
});

test('three-letter language codes are not cut into another language', () => {
  const yt = (l) => guessLang(`https://www.youtube.com/api/timedtext?v=a&lang=${l}`);
  assert.deepEqual(['nan-TW', 'yue-HK', 'vie', 'zh-TW', 'en'].map(yt), ['nan', 'yue', 'vi', 'zh', 'en']);
  assert.deepEqual(['nan', 'yue', 'nb', 'en'].map(chromeLang), ['zh', 'zh', 'no', 'en']);
});
