// Run offline with: node --test scripts/fanfictionnet.test.js
import test from 'node:test';
import assert from 'node:assert/strict';
import { loadPluginInstance } from './live-check-plugin.js';

const site = 'https://m.fanfiction.net/';
const first = `${site}s/555/1/`;
const wrap = (body, after = '') =>
  `<html><head><title>FanFiction</title></head><body><div id="content">${body}</div>${after}</body></html>`;

const story = (text, nav = '') =>
  wrap(
    `<div align="center"><b>Lantern Keeper</b> by <a href="/u/9/">Mira</a></div><hr>
<a href="/book/">Books</a> » <a href="/book/Harry-Potter/">Harry Potter</a> Rated: T, English, Mystery &amp; Hurt/Comfort, [Ann, Ben], Words: 9k+, Published: <span data-xutime="1278984264">x</span> Updated: <span data-xutime="1368059198">y</span><hr>
<img src="/static/script-attribute-c.png"> Chapter 1: The Bell<br>`,
    `<div id="storycontent">${text}</div>${nav}`,
  );
const nav =
  'Ch 1 of <a href="/s/555/3/">3</a> <a href="/s/555/2/">Next »</a><select name="jump"><option value="0">Jump:</option><option value="1">Chapter 1</option><option value="3">Chapter 3</option></select>';
const row = (id, name) =>
  `<div class="bs brb"><a class="pull-right" href="/r/${id}/">12</a><a href="/s/${id}/1/x">${name}</a> <a href="/s/${id}/9/x">»</a> by <a href="/u/9/mira">Mira</a> A keeper and a bell.<div class="gray">T, English</div></div>`;
const lantern = [{ name: 'Lantern Keeper', path: 's/555' }];

async function withPages(pages) {
  const asked = [];
  const plugin = await loadPluginInstance('plugins/english/fanfictionnet.ts', {
    overrides: {
      '@libs/fetch': {
        fetchViaWebview: async url => {
          asked.push(url);
          assert.ok(url.startsWith(site), 'must stay on the plugin site');
          return { ok: true, html: pages[url] ?? wrap('Story Not Found') };
        },
        fetchApi: async () => assert.fail('must use the WebView'),
      },
    },
  });
  return { plugin, asked };
}

test('reads a story and its chapters', async () => {
  const { plugin } = await withPages({ [first]: story('<p>Hi</p>', nav) });
  const novel = await plugin.parseNovel('s/555');
  assert.equal(novel.name, 'Lantern Keeper');
  assert.equal(novel.path, 's/555');
  assert.equal(novel.author, 'Mira');
  assert.equal(novel.status, 'Completed');
  assert.equal(novel.genres, 'Harry Potter, Mystery, Hurt/Comfort');
  assert.deepEqual(
    novel.chapters.map(c => [c.name, c.path]),
    [
      ['Chapter 1: The Bell', 's/555/1'],
      ['Chapter 2', 's/555/2'],
      ['Chapter 3', 's/555/3'],
    ],
  );
  assert.match(novel.chapters[2].releaseTime, /^2013-05-0/);
});

test('a story with one chapter has no list', async () => {
  const { plugin } = await withPages({ [first]: story('<p>Hi</p>') });
  const { chapters } = await plugin.parseNovel('s/555');
  assert.deepEqual(
    chapters.map(c => c.path),
    ['s/555/1'],
  );
});

test('reads chapter text without ads', async () => {
  const { plugin } = await withPages({
    [`${site}s/555/2/`]: story(
      '<p>The end.</p><div class="google-auto-placed">Ad</div><script>ad()</script>',
    ),
  });
  assert.equal(await plugin.parseChapter('s/555/2'), '<p>The end.</p>');
});

test('shows home, a fandom, titles and a pasted link', async () => {
  const home = `${site}j/0/2/0/`;
  const search = `${site}search/?ready=1&keywords=lantern%20keeper&type=story&match=title&ppage=1`;
  const fandom = `${site}book/Harry-Potter/?srt=4&r=10&p=2`;
  const list = wrap(row(555, 'Lantern Keeper'));
  const { plugin, asked } = await withPages({
    [home]: list,
    [search]: list,
    [fandom]: list,
    [first]: story('<p>Hi</p>', nav),
  });
  const filters = structuredClone(plugin.filters);
  assert.deepEqual(await plugin.popularNovels(1, { filters }), lantern);
  assert.deepEqual(await plugin.searchNovels(' lantern keeper ', 1), lantern);
  filters.fandom.value = 'https://www.fanfiction.net/book/Harry-Potter/?p=1';
  assert.deepEqual(await plugin.popularNovels(2, { filters }), lantern);
  filters.title.value = 'lantern keeper';
  assert.deepEqual(await plugin.popularNovels(1, { filters }), lantern);
  const link = 'https://www.fanfiction.net/s/555/2/Lantern-Keeper';
  assert.deepEqual(await plugin.searchNovels(link, 1), lantern);
  // The second title search and the full link need no request.
  assert.deepEqual(asked, [home, search, fandom]);
  // Only lists show the summary, so it is kept for the story's own screen.
  const novel = await plugin.parseNovel('s/555');
  assert.equal(novel.summary, 'A keeper and a bell.');
});

test('stops when the site repeats the last page', async () => {
  const page = n =>
    `${site}search/?ready=1&keywords=bell&type=story&match=title&ppage=${n}`;
  const { plugin } = await withPages({
    [page(1)]: wrap(row(1, 'Bell')),
    [page(2)]: wrap(row(2, 'Bells')),
    [page(3)]: wrap(row(2, 'Bells')),
  });
  const counts = [];
  for (const n of [1, 2, 3]) {
    counts.push((await plugin.searchNovels('bell', n)).length);
  }
  assert.deepEqual(counts, [1, 1, 0]);
});

test('finds the stories of a writer', async () => {
  const { plugin } = await withPages({
    [`${site}search/?ready=1&keywords=less%20wrong&type=writer&ppage=1`]: wrap(
      '<a href="/u/8/Less-Wrongs">Less Wrongs</a><a href="/u/7/Less-Wrong">Less Wrong 1 2/2010</a>',
    ),
    [`${site}u/7/?a=s`]: wrap(row(1, 'Mine') + row(2, 'Other')),
  });
  const names = async (...args) =>
    (await plugin.searchNovels(...args)).map(novel => novel.name);
  assert.deepEqual(await names('author: less wrong', 1), ['Mine', 'Other']);
  assert.deepEqual(await names('author: less wrong', 2), []);
  const filters = structuredClone(plugin.filters);
  filters.author.value = 'less wrong';
  filters.title.value = 'mine';
  const both = await plugin.popularNovels(1, { filters });
  assert.deepEqual(
    both.map(novel => novel.path),
    ['s/1'],
  );
});

test('loads chapter 1 once when a story is opened', async () => {
  const { plugin, asked } = await withPages({
    [first]: story('<p>Hi</p>', nav),
  });
  await plugin.parseNovel('s/555');
  assert.equal(await plugin.parseChapter('s/555/1'), '<p>Hi</p>');
  assert.deepEqual(asked, [first]);
});

test('reports a missing story and a human check', async () => {
  const { plugin } = await withPages({
    [`${site}s/1/1/`]:
      '<html><head><title>Just a moment...</title></head><body></body></html>',
  });
  await assert.rejects(plugin.parseNovel('s/404'), { status: 404 });
  await assert.rejects(plugin.parseNovel('s/1'), /Just a moment/);
});
