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
 * fanfiction.net: Cloudflare answers plain requests with a check, so pages are
 * read in the app's hidden WebView when it has one (`fetchViaWebview`) and
 * fetched directly otherwise. A check that needs the person is reported as
 * `Captcha`, for them to pass in the WebView; the plugin never tries to.
 *
 * Paths: `s/<id>` for a story and `s/<id>/<n>` for a chapter. The site adds a
 * title slug to its links, which changes when a story is renamed, so it is
 * left out. A story has no page of its own: chapter 1 carries its details.
 */
const WEBVIEW_TIMEOUT_MS = 30000;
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
  version = '1.0.0';

  private async page(url: string): Promise<CheerioAPI> {
    const res =
      typeof fetchViaWebview === 'function'
        ? await fetchViaWebview(url, {
            waitForSelector: PAGE_READY,
            timeoutMs: WEBVIEW_TIMEOUT_MS,
          })
        : undefined;
    if (res && (res.ok || res.html)) {
      assertNoChallenge(res.html, url, url);
      const $ = parseHTML(res.html);
      if (!$(PAGE_READY).length) {
        throw createPluginError(PluginError.InvalidResponse, {
          message: `FanFiction.net did not show its page in time: ${url}`,
          url,
        });
      }
      return $;
    }
    const response = await fetchApi(url);
    checkResponse(response);
    const html = await response.text();
    assertNoChallenge(html, url, response.url);
    return parseHTML(html);
  }

  private storyId(link: string | undefined): string | undefined {
    return link?.match(/(?:^|\/)s\/(\d+)(?:[/?#]|$)/)?.[1];
  }

  private absolute(src: string | undefined): string | undefined {
    return src ? new URL(src, this.site).toString() : undefined;
  }

  private stories($: CheerioAPI): Plugin.NovelItem[] {
    const novels: Plugin.NovelItem[] = [];
    const seen = new Set<string>();
    $('.z-list').each((_, item) => {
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

  async searchNovels(
    searchTerm: string,
    pageNo: number,
  ): Promise<Plugin.NovelItem[]> {
    const term = searchTerm.trim();
    // A pasted story link opens that story.
    if (/fanfiction\.net\//i.test(term)) {
      const id = this.storyId(term);
      if (!id || pageNo > 1) return [];
      const novel = await this.parseNovel(`s/${id}`);
      return [{ name: novel.name, path: novel.path, cover: novel.cover }];
    }
    const query = encodeURIComponent(term);
    return this.stories(
      await this.page(
        `${this.site}search/?ready=1&type=story&keywords=${query}&ppage=${pageNo}`,
      ),
    );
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
      author: profile.find('a[href^="/u/"]').first().text().trim(),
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
    fandom: {
      label: 'Fandom, as in its address (book/Harry-Potter)',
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
