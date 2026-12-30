import { fetchApi, fetchViaWebview } from '@libs/fetch';
import { Filters, FilterTypes } from '@libs/filterInputs';
import { NovelStatus } from '@libs/novelStatus';
import {
  assertNoChallenge,
  createPluginError,
  PluginError,
} from '@libs/pluginError';
import { Plugin } from '@/types/plugin';
import { CheerioAPI, load as parseHTML } from 'cheerio';

/**
 * fanfiction.net: a page is asked for directly first, which is quick. Cloudflare
 * may refuse that, and then the app's hidden WebView reads it
 * (`fetchViaWebview`): slower, because it waits for the page's ads as well. A
 * check that needs the person is reported as `Captcha`, for them to pass in the
 * WebView; the plugin never tries to.
 *
 * Paths: `s/<id>` for a story and `s/<id>/<n>` for a chapter. The site adds a
 * title slug to its links, which changes when a story is renamed, so it is
 * left out. A story has no page of its own: chapter 1 carries its details.
 */
const DIRECT_TIMEOUT_MS = 8000;
const WEBVIEW_TIMEOUT_MS = 60000;
/** How long to go straight to the WebView after a direct request is refused. */
const DIRECT_RETRY_MS = 10 * 60 * 1000;
/** Opening a story asks for the same page as its first chapter. */
const RECENT_PAGE_MS = 2 * 60 * 1000;
const RECENT_PAGES = 4;
const PAGE_READY = '#content_wrapper_inner';

const GENRES = [
  'Adventure',
  'Angst',
  'Crime',
  'Drama',
  'Family',
  'Fantasy',
  'Friendship',
  'General',
  'Horror',
  'Humor',
  'Hurt/Comfort',
  'Mystery',
  'Parody',
  'Poetry',
  'Romance',
  'Sci-Fi',
  'Spiritual',
  'Supernatural',
  'Suspense',
  'Tragedy',
  'Western',
];

const FANDOM_SECTIONS =
  /^(?:anime|book|cartoon|comic|game|misc|movie|play|tv)\/[^/]+$/;

class FanFictionNetPlugin implements Plugin.PluginBase {
  id = 'fanfictionnet';
  name = 'FanFiction.net';
  icon = 'src/en/fanfictionnet/icon.png';
  site = 'https://www.fanfiction.net/';
  version = '1.1.0';

  private directBlockedUntil = 0;
  private recentPages: { url: string; html: string; time: number }[] = [];

  /** The page's HTML, or undefined when the site does not give it directly. */
  private async directHtml(url: string): Promise<string | undefined> {
    if (Date.now() < this.directBlockedUntil) return undefined;
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      const html = await Promise.race([
        fetchApi(url).then(res => (res.ok ? res.text() : '')),
        new Promise<string>(resolve => {
          timer = setTimeout(() => resolve(''), DIRECT_TIMEOUT_MS);
        }),
      ]);
      if (html && parseHTML(html)(PAGE_READY).length) return html;
    } catch {
      // The WebView may still get through.
    } finally {
      if (timer !== undefined) clearTimeout(timer);
    }
    this.directBlockedUntil = Date.now() + DIRECT_RETRY_MS;
    return undefined;
  }

  private async webviewHtml(url: string): Promise<string> {
    if (typeof fetchViaWebview !== 'function') {
      throw createPluginError(PluginError.Captcha, { status: 403, url });
    }
    let html: string;
    try {
      const res = await fetchViaWebview(url, {
        waitForSelector: PAGE_READY,
        timeoutMs: WEBVIEW_TIMEOUT_MS,
        settleMs: 0,
      });
      html = res.html;
    } catch {
      throw createPluginError(PluginError.NetworkError, {
        message:
          'FanFiction.net took too long to answer. Try again, or open it in the WebView.',
        url,
      });
    }
    assertNoChallenge(html, url, url);
    if (!parseHTML(html)(PAGE_READY).length) {
      throw createPluginError(PluginError.Captcha, { status: 403, url });
    }
    return html;
  }

  private async page(url: string): Promise<CheerioAPI> {
    const now = Date.now();
    this.recentPages = this.recentPages.filter(
      page => now - page.time < RECENT_PAGE_MS,
    );
    const recent = this.recentPages.find(page => page.url === url);
    if (recent) return parseHTML(recent.html);
    const html = (await this.directHtml(url)) ?? (await this.webviewHtml(url));
    this.recentPages = [
      { url, html, time: Date.now() },
      ...this.recentPages,
    ].slice(0, RECENT_PAGES);
    return parseHTML(html);
  }

  private storyId(link: string | undefined): string | undefined {
    return link?.match(/(?:^|\/)s\/(\d+)(?:[/?#]|$)/)?.[1];
  }

  private absolute(src: string | undefined): string | undefined {
    return src ? new URL(src, this.site).toString() : undefined;
  }

  private stories($: CheerioAPI, rows = '.z-list'): Plugin.NovelItem[] {
    const novels: Plugin.NovelItem[] = [];
    const seen = new Set<string>();
    $(rows).each((_, item) => {
      const link = $(item).find('a.stitle').first();
      const id = this.storyId(link.attr('href'));
      const name = link.text().trim();
      if (!id || !name || seen.has(id)) return;
      seen.add(id);
      novels.push({
        name,
        path: `s/${id}`,
        // `src` is a placeholder until the image is scrolled into view.
        cover: this.absolute(
          $(item).find('img.cimage').first().attr('data-original'),
        ),
      });
    });
    return novels;
  }

  /** Accepts `book/Harry-Potter` or the whole address of a fandom's page. */
  private fandomPath(input: string): string {
    const path = input
      .trim()
      .replace(/^https?:\/\/(?:www\.|m\.)?fanfiction\.net/i, '')
      .replace(/[?#].*$/, '')
      .replace(/^\/+|\/+$/g, '');
    if (path && !FANDOM_SECTIONS.test(path)) {
      throw createPluginError(PluginError.InvalidResponse, {
        message:
          'Write the fandom the way its address does, such as book/Harry-Potter or anime/Naruto.',
      });
    }
    return path;
  }

  async popularNovels(
    pageNo: number,
    {
      showLatestNovels,
      filters,
    }: Plugin.PopularNovelsOptions<typeof this.filters>,
  ): Promise<Plugin.NovelItem[]> {
    const title = filters?.title?.value?.trim() || '';
    const author = filters?.author?.value?.trim() || '';
    if (author) return this.byAuthor(author, title, pageNo);
    if (title) return this.byTitle(title, pageNo);
    const fandom = this.fandomPath(filters?.fandom?.value || '');
    if (!fandom) {
      // Without a fandom the site only offers "Just In", which is one page.
      if (pageNo > 1) return [];
      return this.stories(await this.page(`${this.site}j/0/2/0/`));
    }
    const params = new URLSearchParams();
    params.set('srt', showLatestNovels ? '1' : filters?.sort?.value || '4');
    params.set('r', filters?.rating?.value || '10');
    if (filters?.language?.value) params.set('lan', filters.language.value);
    if (filters?.status?.value) params.set('s', filters.status.value);
    params.set('p', String(pageNo));
    return this.stories(
      await this.page(`${this.site}${fandom}/?${params.toString()}`),
    );
  }

  private async search(
    type: 'story' | 'writer',
    keywords: string,
    pageNo: number,
  ): Promise<CheerioAPI> {
    // Otherwise summaries match too, and bury the story that was asked for.
    const match = type === 'story' ? '&match=title' : '';
    return this.page(
      `${this.site}search/?ready=1&keywords=${encodeURIComponent(keywords)}&type=${type}${match}&ppage=${pageNo}`,
    );
  }

  private async byTitle(
    title: string,
    pageNo: number,
  ): Promise<Plugin.NovelItem[]> {
    return this.stories(await this.search('story', title, pageNo));
  }

  /**
   * The site finds writers, not their stories, so page 1 is the stories of the
   * closest writer, page 2 those of the next one, and so on. When a name is
   * exactly the one asked for, only writers with that name are used.
   */
  private async byAuthor(
    author: string,
    title: string,
    pageNo: number,
  ): Promise<Plugin.NovelItem[]> {
    const linkedId = author.match(/fanfiction\.net\/u\/(\d+)/i)?.[1];
    let ids = linkedId ? [linkedId] : [];
    if (!linkedId) {
      const $ = await this.search('writer', author, 1);
      const simple = (name: string) =>
        name.toLowerCase().replace(/[\s._'-]+/g, '');
      const writers: { id: string; exact: boolean }[] = [];
      $(PAGE_READY)
        .find('a[href*="/u/"]')
        .each((_, link) => {
          const match = $(link)
            .attr('href')
            ?.match(/\/u\/(\d+)(?:\/([^/?#]+))?/);
          if (!match || writers.some(writer => writer.id === match[1])) return;
          // The link's text may hold more than the name; its address does not.
          const names = [$(link).text(), match[2] || ''].map(simple);
          writers.push({
            id: match[1],
            exact: names.indexOf(simple(author)) !== -1,
          });
        });
      const exact = writers.filter(writer => writer.exact);
      ids = (exact.length ? exact : writers).map(writer => writer.id);
    }
    const id = ids[pageNo - 1];
    if (!id) return [];
    // The writer's favorites are on the same page, as `favstories`.
    const novels = this.stories(
      await this.page(`${this.site}u/${id}/`),
      '.z-list.mystories',
    );
    const wanted = title.toLowerCase();
    return novels.filter(
      novel => novel.name.toLowerCase().indexOf(wanted) !== -1,
    );
  }

  /** Looks for titles; `author: name` looks for a writer's stories instead. */
  async searchNovels(
    searchTerm: string,
    pageNo: number,
  ): Promise<Plugin.NovelItem[]> {
    const term = searchTerm.trim();
    const story = term.match(
      /fanfiction\.net\/s\/(\d+)(?:\/\d+)?(?:\/([^/?#\s]+))?/i,
    );
    if (story) {
      if (pageNo > 1) return [];
      const path = `s/${story[1]}`;
      // The link names the story, so it can be offered without loading it.
      if (story[2]) return [{ name: story[2].replace(/-+/g, ' '), path }];
      const novel = await this.parseNovel(path);
      return [{ name: novel.name, path, cover: novel.cover }];
    }
    const author = term.match(/^(?:author|by):\s*(.+)$/i)?.[1];
    if (author || /fanfiction\.net\/u\/\d+/i.test(term)) {
      return this.byAuthor(author || term, '', pageNo);
    }
    return this.byTitle(term, pageNo);
  }

  private async storyPage(
    id: string,
    chapter: string,
    notFound:
      | typeof PluginError.NovelNotFound
      | typeof PluginError.ChapterNotFound,
  ): Promise<CheerioAPI> {
    const url = `${this.site}s/${id}/${chapter}/`;
    const $ = await this.page(url);
    if (!$('#storytext').length) {
      // The site answers a missing story or chapter with an ordinary page.
      const missing =
        /story not found|unable to locate story|chapter not found/i.test(
          $(PAGE_READY).text(),
        );
      throw createPluginError(
        missing ? notFound : PluginError.InvalidResponse,
        missing ? { status: 404, url } : { url },
      );
    }
    return $;
  }

  async parseNovel(novelPath: string): Promise<Plugin.SourceNovel> {
    const id = this.storyId(novelPath);
    if (!id) {
      throw createPluginError(PluginError.NovelNotFound, { url: novelPath });
    }
    const $ = await this.storyPage(id, '1', PluginError.NovelNotFound);
    const profile = $('#profile_top');
    const details = profile.find('span.xgray').first();
    // "Rated: Fiction T - English - Humor/Romance - [A, B] C - Chapters: 3 - ..."
    const parts = details
      .text()
      .split(/\s+-\s+/)
      .map(part => part.trim());
    const isGenres = (part: string) =>
      part
        .replace('Hurt/Comfort', 'Hurt-Comfort')
        .split('/')
        .every(
          genre =>
            GENRES.indexOf(genre.replace('Hurt-Comfort', 'Hurt/Comfort')) !==
            -1,
        );
    // A story without a genre has its characters there instead.
    const genres = parts[2] && isGenres(parts[2]) ? parts[2] : '';
    // The last link is the fandom; the one before it is its section.
    const fandom = $('#pre_story_links a').last().text().trim();

    const novel: Plugin.SourceNovel = {
      path: `s/${id}`,
      name: profile.find('b.xcontrast_txt').first().text().trim() || 'Untitled',
      author: profile.find('a[href*="/u/"]').first().text().trim(),
      cover: this.absolute(
        profile.find('img.cimage').first().attr('data-original') ||
          $('img.lazy.cimage').first().attr('data-original'),
      ),
      summary: profile.find('div.xcontrast_txt').first().text().trim(),
      status: parts.some(part => /^Status:\s*Complete/i.test(part))
        ? NovelStatus.Completed
        : NovelStatus.Ongoing,
      genres: [
        fandom,
        ...genres
          .replace('Hurt/Comfort', 'Hurt-Comfort')
          .split('/')
          .map(genre => genre.replace('Hurt-Comfort', 'Hurt/Comfort')),
      ]
        .filter(Boolean)
        .join(', '),
    };

    // The list is on the page twice, above and below the text.
    const options = $('select[name="chapter"]').first().find('option');
    const chapters: Plugin.ChapterItem[] = [];
    options.each((_, option) => {
      const number = parseInt($(option).attr('value') || '', 10);
      if (isNaN(number)) return;
      chapters.push({
        name: $(option).text().trim() || `Chapter ${number}`,
        path: `s/${id}/${number}`,
        chapterNumber: number,
      });
    });
    if (!chapters.length) {
      chapters.push({ name: novel.name, path: `s/${id}/1`, chapterNumber: 1 });
    }
    // Dates are given for the story only: first published, then last updated.
    const times = details
      .find('span[data-xutime]')
      .map((_, el) => parseInt($(el).attr('data-xutime') || '', 10))
      .toArray()
      .filter(time => !isNaN(time));
    if (times.length) {
      const iso = (time: number) => new Date(time * 1000).toISOString();
      chapters[0].releaseTime = iso(Math.min(...times));
      chapters[chapters.length - 1].releaseTime = iso(Math.max(...times));
    }
    novel.chapters = chapters;
    return novel;
  }

  async parseChapter(chapterPath: string): Promise<string> {
    const id = this.storyId(chapterPath);
    const number = chapterPath.match(/s\/\d+\/(\d+)/)?.[1];
    if (!id || !number) {
      throw createPluginError(PluginError.ChapterNotFound, {
        url: chapterPath,
      });
    }
    const $ = await this.storyPage(id, number, PluginError.ChapterNotFound);
    const text = $('#storytext').first();
    text
      .find('script, style, ins, iframe, .google-auto-placed, .adsbygoogle')
      .remove();
    if (!text.text().trim() && !text.find('img').length) {
      throw createPluginError(PluginError.EmptyContent);
    }
    return text.html() || '';
  }

  resolveUrl = (path: string, isNovel?: boolean) =>
    `${this.site}${path}${isNovel ? '/1/' : '/'}`;

  filters = {
    title: {
      label: 'Title',
      value: '',
      type: FilterTypes.TextInput,
    },
    author: {
      label: 'Author',
      value: '',
      type: FilterTypes.TextInput,
    },
    fandom: {
      label: 'Or browse a fandom, as in its address (book/Harry-Potter)',
      value: '',
      type: FilterTypes.TextInput,
    },
    sort: {
      label: 'Sort by (needs a fandom)',
      value: '4',
      options: [
        { label: 'Favorites', value: '4' },
        { label: 'Follows', value: '5' },
        { label: 'Reviews', value: '3' },
        { label: 'Update date', value: '1' },
        { label: 'Publish date', value: '2' },
      ],
      type: FilterTypes.Picker,
    },
    rating: {
      label: 'Rating (needs a fandom)',
      value: '10',
      options: [
        { label: 'All', value: '10' },
        { label: 'K to T', value: '103' },
        { label: 'M', value: '4' },
      ],
      type: FilterTypes.Picker,
    },
    language: {
      label: 'Language (needs a fandom)',
      value: '',
      options: [
        { label: 'All', value: '' },
        { label: 'English', value: '1' },
        { label: 'Spanish', value: '2' },
        { label: 'Portuguese', value: '8' },
      ],
      type: FilterTypes.Picker,
    },
    status: {
      label: 'Status (needs a fandom)',
      value: '',
      options: [
        { label: 'All', value: '' },
        { label: 'In progress', value: '1' },
        { label: 'Complete', value: '2' },
      ],
      type: FilterTypes.Picker,
    },
  } satisfies Filters;
}

export default new FanFictionNetPlugin();
