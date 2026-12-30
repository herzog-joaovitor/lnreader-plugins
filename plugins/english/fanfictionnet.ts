import { fetchApi, fetchViaWebview } from '@libs/fetch';
import { Filters, FilterTypes } from '@libs/filterInputs';
import { NovelStatus } from '@libs/novelStatus';
import {
  assertNoChallenge,
  checkResponse,
  createPluginError,
  PluginError,
} from '@libs/pluginError';
import { Plugin } from '@/types/plugin';
import { CheerioAPI, load as parseHTML } from 'cheerio';

/**
 * fanfiction.net, read from its mobile site. Phones asking for the desktop site
 * can be sent to the mobile one, and the app's hidden WebView does not follow a
 * page to another address: it waits until it times out.
 *
 * Cloudflare refuses plain requests, so that WebView (`fetchViaWebview`) reads
 * every page. A check that needs the person is reported as `Captcha`, for them
 * to pass in the visible WebView; the plugin never tries to.
 *
 * Paths: `s/<id>` for a story and `s/<id>/<n>` for a chapter. The site adds a
 * title slug to its links, which changes when a story is renamed, so it is
 * left out. A story has no page of its own: chapter 1 carries its details. The
 * mobile site numbers chapters without naming them, and shows the summary only
 * in lists.
 */
const WEBVIEW_TIMEOUT_MS = 30000;
/** Opening a story asks for the same page as its first chapter. */
const RECENT_PAGE_MS = 2 * 60 * 1000;
const RECENT_PAGES = 4;
const PAGE_READY = '#content';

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
  site = 'https://m.fanfiction.net/';
  version = '1.2.0';

  private lastPage = { list: '', first: '' };
  private summaries: Record<string, string> = {};
  private recentPages: { url: string; html: string; time: number }[] = [];

  /** Says what the app was given instead, so that a report can be acted on. */
  private noPage(url: string, seen: string, started: number): Error {
    const seconds = Math.round((Date.now() - started) / 1000);
    const address = url.replace(this.site, '/');
    return createPluginError(PluginError.Captcha, {
      status: 403,
      message: `FanFiction.net did not give this page. Open it in the WebView, then try again. [${this.version} ${address} ${seconds}s: ${seen}]`,
      url,
    });
  }

  private async load(url: string): Promise<string> {
    const started = Date.now();
    if (typeof fetchViaWebview !== 'function') {
      const response = await fetchApi(url);
      checkResponse(response);
      const html = await response.text();
      assertNoChallenge(html, url, response.url);
      return html;
    }
    let html: string;
    try {
      const res = await fetchViaWebview(url, {
        waitForSelector: PAGE_READY,
        timeoutMs: WEBVIEW_TIMEOUT_MS,
      });
      html = res.html;
    } catch (error) {
      const reason = error instanceof Error ? error.message : String(error);
      throw this.noPage(url, reason, started);
    }
    const $ = parseHTML(html);
    if (!$(PAGE_READY).length) {
      const title = $('title').first().text().trim() || 'no title';
      throw this.noPage(url, `"${title}"`, started);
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
    const html = await this.load(url);
    this.recentPages = [
      { url, html, time: Date.now() },
      ...this.recentPages,
    ].slice(0, RECENT_PAGES);
    return parseHTML(html);
  }

  private storyId(link: string | undefined): string | undefined {
    return link?.match(/(?:^|\/)s\/(\d+)(?:[/?#]|$)/)?.[1];
  }

  private stories($: CheerioAPI): Plugin.NovelItem[] {
    const novels: Plugin.NovelItem[] = [];
    const seen = new Set<string>();
    $(PAGE_READY)
      .find('a[href*="/s/"]')
      .each((_, el) => {
        const link = $(el);
        const id = this.storyId(link.attr('href'));
        const name = link.text().trim();
        // A second link, "»", goes to the story's last chapter.
        if (!id || !name || name === '»' || seen.has(id)) return;
        seen.add(id);
        novels.push({ name, path: `s/${id}` });
        const row = link.closest('.bs').clone();
        row.find('a, img, .gray').remove();
        const summary = row
          .text()
          .replace(/\s+/g, ' ')
          .replace(/^\s*by\s/, '')
          .trim();
        if (summary) this.summaries[id] = summary;
      });
    return novels;
  }

  /** Ends a list when the site answers a page past the last one with that one. */
  private nextStories(
    $: CheerioAPI,
    list: string,
    pageNo: number,
  ): Plugin.NovelItem[] {
    const novels = this.stories($);
    const first = novels.length ? novels[0].path : '';
    const repeated =
      pageNo > 1 &&
      this.lastPage.list === list &&
      this.lastPage.first === first;
    this.lastPage = { list, first };
    return repeated ? [] : novels;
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
    const list = `${fandom}/?${params.toString()}`;
    return this.nextStories(
      await this.page(`${this.site}${list}&p=${pageNo}`),
      list,
      pageNo,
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
    return this.nextStories(
      await this.search('story', title, pageNo),
      `title ${title}`,
      pageNo,
    );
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
    const novels = this.stories(await this.page(`${this.site}u/${id}/?a=s`));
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
      return [{ name: novel.name, path }];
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
    if (!$('#storycontent').length) {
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
    const content = $(PAGE_READY).first();
    const heading = content.find('div[align="center"]').first();
    // "Rated: T, English, Mystery & Friendship, [A, B] C, Words: 142k+, ..."
    const details = content.text().replace(/\s+/g, ' ');
    const genres = (details.match(/Rated: [^,]+, [^,]+, ([^,]+),/)?.[1] || '')
      .split(' & ')
      .map(genre => genre.trim());
    const isGenres = genres.every(genre => GENRES.indexOf(genre) !== -1);
    // The first links after the heading are the section and the fandom.
    const fandoms = content
      .find('a')
      .filter((_, el) => {
        const href = ($(el).attr('href') || '')
          .replace(/^https?:\/\/[^/]+/, '')
          .replace(/^\/+|\/+$/g, '');
        return FANDOM_SECTIONS.test(href) || /crossovers?\//i.test(href);
      })
      .map((_, el) => $(el).text().trim())
      .toArray();
    const complete =
      /Status: Complete|, complete\b/i.test(details) ||
      content.find('img[src*="script-attribute-c"]').length > 0;

    const novel: Plugin.SourceNovel = {
      path: `s/${id}`,
      name: heading.find('b').first().text().trim() || 'Untitled',
      author: heading.find('a[href*="/u/"]').first().text().trim(),
      summary: this.summaries[id],
      status: complete ? NovelStatus.Completed : NovelStatus.Ongoing,
      genres: [...fandoms, ...(isGenres ? genres : [])]
        .filter(Boolean)
        .join(', '),
    };

    // The page links to the last chapter and has a list of numbers to jump to.
    let count = 1;
    $('a[href*="/s/"]').each((_, el) => {
      const link = ($(el).attr('href') || '').match(/\/s\/(\d+)\/(\d+)/);
      if (link && link[1] === id) count = Math.max(count, Number(link[2]));
    });
    $('select[name="jump"] option').each((_, el) => {
      count = Math.max(count, Number($(el).attr('value')) || 0);
    });
    const firstTitle = details.match(/ Chapter 1: (.+?)\s*$/)?.[1];
    const chapters: Plugin.ChapterItem[] = [];
    for (let number = 1; number <= count; number++) {
      chapters.push({
        name:
          number === 1 && firstTitle
            ? `Chapter 1: ${firstTitle}`
            : `Chapter ${number}`,
        path: `s/${id}/${number}`,
        chapterNumber: number,
      });
    }
    // Dates are given for the story only: first published, then last updated.
    const times = content
      .find('span[data-xutime]')
      .map((_, el) => parseInt($(el).attr('data-xutime') || '', 10))
      .toArray()
      .filter(time => !isNaN(time));
    if (times.length) {
      const iso = (time: number) => new Date(time * 1000).toISOString();
      chapters[0].releaseTime = iso(Math.min(...times));
      chapters[count - 1].releaseTime = iso(Math.max(...times));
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
    const text = $('#storycontent').first();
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
