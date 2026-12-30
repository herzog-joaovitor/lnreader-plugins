import test from 'node:test';
import assert from 'node:assert/strict';
import { loadPluginInstance } from './live-check-plugin.js';

const wrap = body =>
  `<html><head><title>FanFiction</title></head><body><div id="content_wrapper_inner">${body}</div></body></html>`;

const story = (body, options) =>
  wrap(`<div id="pre_story_links"><a class="xcontrast_txt" href="/book/">Books</a><a class="xcontrast_txt" href="/book/Harry-Potter/">Harry Potter</a></div>
<div id="profile_top"><img class="lazy cimage" src="/static/images/d_60_90.jpg" data-original="/image/75/180/">
<button>Follow/Fav</button><b class="xcontrast_txt">Lantern Keeper</b> By: <a class="xcontrast_txt" href="/u/9/Mira">Mira</a>
<div style="margin-top:2px" class="xcontrast_txt">A keeper and a bell.</div>
<span class="xgray xcontrast_txt">Rated: <a href="https://www.fictionratings.com/">Fiction T</a> - English - Hurt/Comfort/Romance - [Ann, Ben] - Chapters: 2 - Words: 900 - Updated: <span data-xutime="1368059198">5/8</span> - Published: <span data-xutime="1278984264">7/12/2010</span> - Status: Complete - id: 555 </span></div>
${options}<div id="storytextp"><div id="storytext">${body}</div></div>${options}`);

const select =
  '<select id="chap_select" name="chapter"><option value="1" selected>1. The Bell</option><option value="2">2. Fog</option></select>';

async function withPages(pages, direct = false) {
  const asked = [];
  const plugin = await loadPluginInstance('plugins/english/fanfictionnet.ts', {
    overrides: {
      '@libs/fetch': {
        fetchViaWebview: async url => {
          asked.push(url);
          return { ok: true, html: pages[url] ?? wrap('Story Not Found') };
        },
        fetchApi: async url => {
          if (!direct) return { ok: false, status: 403 };
          asked.push(`direct ${url}`);
          return { ok: true, text: async () => pages[url] };
        },
      },
    },
  });
  return { plugin, asked };
}

const first = 'https://www.fanfiction.net/s/555/1/';

test('reads a story and its chapters', async () => {
  const { plugin } = await withPages({ [first]: story('<p>Hi</p>', select) });
  const novel = await plugin.parseNovel('s/555');
  assert.equal(novel.name, 'Lantern Keeper');
  assert.equal(novel.path, 's/555');
  assert.equal(novel.author, 'Mira');
  assert.equal(novel.summary, 'A keeper and a bell.');
  assert.equal(novel.status, 'Completed');
  assert.equal(novel.genres, 'Harry Potter, Hurt/Comfort, Romance');
  assert.equal(novel.cover, 'https://www.fanfiction.net/image/75/180/');
  assert.deepEqual(
    novel.chapters.map(c => [c.name, c.path]),
    [
      ['1. The Bell', 's/555/1'],
      ['2. Fog', 's/555/2'],
    ],
  );
  assert.match(novel.chapters[1].releaseTime, /^2013-05-0/);
});

test('a story with one chapter has no list', async () => {
  const { plugin } = await withPages({ [first]: story('<p>Hi</p>', '') });
  const { chapters } = await plugin.parseNovel('s/555');
  assert.deepEqual(
    chapters.map(c => c.path),
    ['s/555/1'],
  );
});

test('reads chapter text without ads', async () => {
  const { plugin } = await withPages({
    'https://www.fanfiction.net/s/555/2/': story(
      '<p>The end.</p><div class="google-auto-placed">Ad</div><script>ad()</script>',
      select,
    ),
  });
  assert.equal(await plugin.parseChapter('s/555/2'), '<p>The end.</p>');
});

test('lists, searches and opens a pasted link', async () => {
  const list = wrap(
    '<div class="z-list zhover"><a class="stitle" href="/s/555/1/Lantern-Keeper"><img class="lazy cimage" src="/x.jpg" data-original="/image/75/75/">Lantern Keeper</a> <a href="/s/555/2/Lantern-Keeper">»</a> by <a href="/u/9/Mira">Mira</a></div>',
  );
  const search =
    'https://www.fanfiction.net/search/?ready=1&keywords=lantern%20keeper&type=story&match=title&ppage=1';
  const fandom = 'https://www.fanfiction.net/book/Harry-Potter/?srt=4&r=10&p=2';
  const { plugin, asked } = await withPages({
    [search]: list,
    [fandom]: list,
    [first]: story('<p>Hi</p>', select),
  });
  const expected = [
    {
      name: 'Lantern Keeper',
      path: 's/555',
      cover: 'https://www.fanfiction.net/image/75/75/',
    },
  ];
  assert.deepEqual(await plugin.searchNovels(' lantern keeper ', 1), expected);
  const filters = structuredClone(plugin.filters);
  filters.fandom.value = 'https://m.fanfiction.net/book/Harry-Potter/?p=1';
  assert.deepEqual(await plugin.popularNovels(2, { filters }), expected);
  filters.title.value = 'lantern keeper';
  assert.deepEqual(await plugin.popularNovels(1, { filters }), expected);
  const link = 'https://m.fanfiction.net/s/555/2/Lantern-Keeper';
  assert.deepEqual(await plugin.searchNovels(link, 1), [
    { name: 'Lantern Keeper', path: 's/555' },
  ]);
  // The second title search and the full link need no request.
  assert.deepEqual(asked, [search, fandom]);
});

test('finds the stories of a writer, without their favorites', async () => {
  const site = 'https://www.fanfiction.net/';
  const row = (kind, id, name) =>
    `<div class="z-list ${kind}"><a class="stitle" href="/s/${id}/1/x">${name}</a></div>`;
  const { plugin } = await withPages({
    [`${site}search/?ready=1&keywords=less%20wrong&type=writer&ppage=1`]: wrap(
      '<a href="/u/8/Less-Wrongs">Less Wrongs</a><a href="/u/7/Less-Wrong">Less Wrong 1 2/2010</a>',
    ),
    [`${site}u/7/`]: wrap(
      row('mystories', 1, 'Mine') +
        row('mystories', 2, 'Other') +
        row('favstories', 3, 'Not mine'),
    ),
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

test('asks directly first, and loads chapter 1 once', async () => {
  const { plugin, asked } = await withPages(
    { [first]: story('<p>Hi</p>', select) },
    true,
  );
  await plugin.parseNovel('s/555');
  assert.equal(await plugin.parseChapter('s/555/1'), '<p>Hi</p>');
  assert.deepEqual(asked, [`direct ${first}`]);
});

test('reports a missing story and a human check', async () => {
  const { plugin } = await withPages({
    'https://www.fanfiction.net/s/1/1/':
      '<html><head><title>Just a moment...</title></head><body></body></html>',
  });
  await assert.rejects(plugin.parseNovel('s/404'), { status: 404 });
  await assert.rejects(plugin.parseNovel('s/1'), /open in webview/);
});
