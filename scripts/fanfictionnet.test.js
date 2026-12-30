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
  filters.fandom.value = '';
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

const day = 86400;
const now = Math.floor(Date.now() / 1000);
/** A list row, as the mobile site writes them. */
const story2 = (id, name, details, age = 0, done = false) =>
  `<div class="bs">${done ? '<img src="/static/script-attribute-c.png">' : ''}<a href="/s/${id}/1/x">${name}</a> by <a href="/u/9/m">M</a> Text.<div class="gray">${details.replace('DATE', `published: <span data-xutime="${now - age * day}">Jul 7, 2024</span>`)}</div></div>`;
const form =
  '<a href="/crossovers/Harry-Potter/224/">53K</a><select name="c1"><option value="0">All</option><option value="9">Harriet P.</option><option value="1">Harry P.</option><option value="3">Hermione G.</option></select><select name="v1"><option value="0">World: All</option><option value="7">Marauders</option></select>';
const base = `${site}book/Harry-Potter/?srt=4&r=10`;

async function filtered(pages, values, pageNo = 1) {
  const { plugin, asked } = await withPages(pages);
  const filters = structuredClone(plugin.filters);
  for (const key of Object.keys(values)) filters[key].value = values[key];
  const novels = await plugin.popularNovels(pageNo, { filters });
  return { names: novels.map(n => n.name), asked, plugin, filters };
}

test('asks a fandom page for everything the site can filter', async () => {
  const formPage = `${site}book/Harry-Potter/?&srt=4&r=10`;
  const wanted = `${site}book/Harry-Potter/?srt=5&r=4&g1=3&g2=2&lan=2&len=60&s=2&c1=1&c2=3&v1=7&pm=1&p=1`;
  const { names, asked } = await filtered(
    {
      [formPage]: wrap(form),
      [wanted]: wrap(form + story2(1, 'One', 'M, Spanish, words: 70k+, DATE')),
    },
    {
      fandom: 'harry potter',
      sort: '5',
      rating: '4',
      genre: '3',
      genre2: '2',
      language: '2',
      length: 'o60',
      status: '2',
      characters: 'Harry Potter, hermione',
      pairing: true,
      world: 'Marauders',
    },
  );
  assert.deepEqual(asked, [formPage, wanted]);
  assert.deepEqual(names, ['One']);
});

test('explains an unknown character or fandom', async () => {
  const pages = { [`${site}book/Harry-Potter/?&srt=4&r=10`]: wrap(form) };
  await assert.rejects(
    filtered(pages, { fandom: 'Harry Potter', characters: 'Naruto' }),
    /no character "Naruto".*Harriet P\., Harry P\./,
  );
  await assert.rejects(filtered({}, { fandom: 'Zzz' }), /Choose its section/);
});

test('does the filtering the site leaves out, over several pages', async () => {
  const query = `${base}&_g1=2`;
  const pages = {
    [`${query}&p=1`]: wrap(
      story2(1, 'Love', 'T, English, Humor & Romance, words: 5k+, DATE') +
        story2(2, 'Draco', 'T, English, words: 5k+, DATE, Harry P., Draco M.'),
    ),
    [`${query}&p=2`]: wrap(
      story2(3, 'Fun', 'T, English, Humor, words: 5k+, DATE, Harry P.') +
        story2(4, 'Odd row', 'something new'),
    ),
    [`${query}&p=3`]: wrap(
      story2(5, 'More', 'K, English, Sci-Fi, words: 1k+, DATE'),
    ),
  };
  const values = {
    fandom: 'book/Harry-Potter',
    noGenre: '2',
    noCharacters: 'draco malfoy',
  };
  const { names, plugin, filters, asked } = await filtered(pages, values);
  assert.deepEqual(names, ['Fun', 'Odd row']);
  const next = async n =>
    (await plugin.popularNovels(n, { filters })).map(novel => novel.name);
  assert.deepEqual(await next(2), ['More']);
  assert.deepEqual(await next(2), ['More']);
  assert.deepEqual(await next(3), []);
  assert.equal(asked.length, 4);
});

test('a time range stops at the first older story', async () => {
  const pages = {
    [`${site}book/Harry-Potter/?srt=2&r=10&t=12&p=1`]: wrap(
      story2(1, 'New', 'T, English, words: 5k+, DATE', 2) +
        story2(2, 'Old', 'T, English, words: 5k+, DATE', 9),
    ),
  };
  const values = { fandom: 'Harry Potter', time: '12' };
  const { names, plugin, filters, asked } = await filtered(pages, values);
  assert.deepEqual(names, ['New']);
  assert.deepEqual(await plugin.popularNovels(2, { filters }), []);
  assert.equal(asked.length, 1);
});

test('narrows a title search', async () => {
  const wanted = `${site}search/?ready=1&keywords=bell&type=story&match=any&categoryid=224&censorid=103&languageid=1&statusid=2&genreid=3&words=5&formatid=2&sort=dateupdate&ppage=1`;
  const { names } = await filtered(
    {
      [`${site}book/Harry-Potter/?&srt=4&r=10`]: wrap(form),
      [wanted]: wrap(
        story2(
          1,
          'A',
          'Harry Potter, T, English, Humor & Drama, chapters: 2, words: 45k+, favs: 1k+, DATE, [Harry P., Ginny W.] Ron W.',
        ) +
          story2(
            2,
            'B',
            'Harry Potter, T, English, Humor & Drama, words: 31k+, DATE, [Harry P., Ginny W.]',
          ) +
          story2(
            3,
            'C',
            'Harry Potter, T, English, Humor, words: 45k+, DATE, [Harry P., Ginny W.]',
          ) +
          story2(
            4,
            'D',
            'Harry Potter, T, English, Humor & Drama, words: 45k+, DATE, [Ron W., Ginny W.] Harry P.',
          ),
      ),
    },
    {
      title: 'bell',
      match: 'any',
      fandom: 'Harry Potter',
      rating: '103',
      language: '1',
      status: '2',
      genre: '3',
      genre2: '4',
      length: 'o40',
      crossovers: '2',
      sort: '1',
      characters: 'harry, ginny weasley',
      pairing: true,
    },
  );
  assert.deepEqual(names, ['A']);
});

test('filters the home list and a writer in the app', async () => {
  const rows =
    story2(
      1,
      'A',
      "Hanna is not a Boy's Name, M, Spanish, Angst, words: 900, DATE",
      0,
      true,
    ) +
    story2(2, 'B', 'House, M.D., K+, English, words: 12k+, DATE') +
    story2(
      3,
      'C',
      'Harry Potter & Bleach, K+, English, Angst, words: 1.2m+, DATE',
    );
  const home = { [`${site}j/0/2/0/`]: wrap(rows) };
  assert.deepEqual((await filtered(home, { status: '2' })).names, ['A']);
  assert.deepEqual((await filtered(home, { genre: '1' })).names, ['B']);
  assert.deepEqual((await filtered(home, { rating: '102' })).names, ['B', 'C']);
  assert.deepEqual((await filtered(home, { length: 'o300' })).names, ['C']);
  const writer = { [`${site}u/7/?a=s`]: wrap(rows) };
  const author = 'https://www.fanfiction.net/u/7/x';
  assert.deepEqual(
    (await filtered(writer, { author, fandom: 'harry potter' })).names,
    ['C'],
  );
});

test('opens crossovers and finds smaller fandoms by name', async () => {
  const crossed = `${site}Harry-Potter-Crossovers/224/0/?srt=4&r=10&p=1`;
  const { names } = await filtered(
    {
      [`${site}book/Harry-Potter/?&srt=4&r=10`]: wrap(form),
      [crossed]: wrap(
        story2(1, 'X', 'Harry Potter & Bleach, T, English, DATE'),
      ),
    },
    { fandom: 'Harry Potter', crossovers: '1' },
  );
  assert.deepEqual(names, ['X']);
  const small = await filtered(
    {
      [`${site}book/?l=h`]: wrap('<a href="/book/Half-Magic/">Half Magic</a>'),
      [`${site}book/Half-Magic/?srt=4&r=10&p=1`]: wrap(
        story2(1, 'Coin', 'K, English, words: 1k+, DATE'),
      ),
    },
    { fandom: 'half magic', section: 'book' },
  );
  assert.deepEqual(small.names, ['Coin']);
  const { plugin, asked } = await withPages({});
  const found = await plugin.getFilterSuggestions('fandom', 'pokem');
  assert.deepEqual(found[0], {
    label: 'Pokémon (Games)',
    value: 'game/Pok%C3%A9mon',
  });
  assert.equal(asked.length, 0);
});

test('suggests fandoms, characters and worlds', async () => {
  const formPage = `${site}book/Harry-Potter/?&srt=4&r=10`;
  const { plugin, asked } = await withPages({
    [formPage]: wrap(form),
    [`${site}anime/Naruto/?&srt=4&r=10`]: wrap(
      '<select name="c1"><option value="5">Naruto U.</option></select>',
    ),
  });
  const ask = async (key, text) => {
    const found = await plugin.getFilterSuggestions(key, text);
    return found.map(option => option.value);
  };
  await assert.rejects(ask('characters', 'har'), /fandom first/);
  const har = await plugin.getFilterSuggestions('fandom', 'Har');
  assert.deepEqual(har[0], {
    label: 'Harry Potter (Books)',
    value: 'book/Harry-Potter',
  });
  assert.equal((await ask('fandom', 'star wars'))[0], 'movie/Star-Wars');
  assert.deepEqual(asked, []);

  // The app asks once more with the choice itself, which loads its characters.
  await assert.rejects(ask('fandom', 'book/Harry-Potter'));
  assert.deepEqual(await ask('characters', 'har'), [
    'Harriet P., ',
    'Harry P., ',
  ]);
  assert.deepEqual(await ask('characters', 'Harry Potter'), ['Harry P., ']);
  assert.deepEqual(await ask('noCharacters', 'Harry P., h'), [
    'Harry P., Harriet P., ',
    'Harry P., Hermione G., ',
  ]);
  assert.deepEqual(await ask('characters', 'Harry P.,'), []);
  assert.deepEqual(asked, [formPage]);

  await assert.rejects(ask('fandom', 'anime/Naruto'));
  const [naruto] = await plugin.getFilterSuggestions('characters', 'nar');
  assert.equal(naruto.label, 'Naruto U. (Naruto)');
});

test('puts suggestions in lists the app can show', async () => {
  const formPage = `${site}book/Harry-Potter/?&srt=4&r=10`;
  const wanted = `${site}book/Harry-Potter/?srt=4&r=10&c1=1&v1=7&p=1`;
  const { plugin, asked } = await withPages({
    [formPage]: wrap(form),
    [wanted]: wrap(
      form +
        story2(1, 'A', 'T, English, words: 1k+, DATE, Harry P.') +
        story2(2, 'B', 'T, English, words: 1k+, DATE, Harry P., Hermione G.'),
    ),
    [`${site}anime/Naruto/?&srt=4&r=10`]: wrap(
      '<select name="c1"><option value="5">Naruto U.</option></select>',
    ),
    [`${site}anime/Naruto/?srt=4&r=10&p=1`]: wrap(
      story2(3, 'N', 'T, English, words: 1k+, DATE'),
    ),
  });
  const { fandomPick, cast, world } = plugin.filters;
  const labels = filter => filter.options.map(option => option.label);
  await plugin.getFilterSuggestions('fandom', 'har');
  await plugin.getFilterSuggestions('fandom', 'nar');
  assert.equal(labels(fandomPick)[1], 'Naruto (Anime and manga)');
  assert.ok(labels(fandomPick).includes('Harvest Moon (Games)'));
  assert.equal(new Set(labels(fandomPick)).size, fandomPick.options.length);
  await plugin.getFilterSuggestions('fandom', 'harry');
  await new Promise(resolve => setTimeout(resolve, 1600));
  // Only the last fandom typed is loaded.
  assert.deepEqual(asked, [formPage]);
  assert.equal(cast.label, 'Characters of Harry Potter');
  assert.deepEqual(labels(cast), ['Harriet P.', 'Harry P.', 'Hermione G.']);
  assert.deepEqual(labels(world), ['All', 'Marauders']);
  await plugin.getFilterSuggestions('characters', 'her');
  assert.equal(labels(cast)[0], 'Hermione G.');

  const filters = structuredClone(plugin.filters);
  filters.fandom.value = 'har';
  filters.fandomPick.value = 'book/Harry-Potter';
  filters.cast.value = { include: ['Harry P.'], exclude: ['Hermione G.'] };
  filters.world.value = 'Marauders';
  const names = async () =>
    (await plugin.popularNovels(1, { filters })).map(novel => novel.name);
  assert.deepEqual(await names(), ['A']);
  // Text typed after a choice wins, and the other fandom's choices are dropped.
  filters.fandom.value = 'naruto';
  assert.deepEqual(await names(), ['N']);
  assert.equal(cast.label, 'Characters of Naruto');
});
