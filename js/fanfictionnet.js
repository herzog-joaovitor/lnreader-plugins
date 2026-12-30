"use strict";
var __awaiter = (this && this.__awaiter) || function (thisArg, _arguments, P, generator) {
    function adopt(value) { return value instanceof P ? value : new P(function (resolve) { resolve(value); }); }
    return new (P || (P = Promise))(function (resolve, reject) {
        function fulfilled(value) { try { step(generator.next(value)); } catch (e) { reject(e); } }
        function rejected(value) { try { step(generator["throw"](value)); } catch (e) { reject(e); } }
        function step(result) { result.done ? resolve(result.value) : adopt(result.value).then(fulfilled, rejected); }
        step((generator = generator.apply(thisArg, _arguments || [])).next());
    });
};
var __generator = (this && this.__generator) || function (thisArg, body) {
    var _ = { label: 0, sent: function() { if (t[0] & 1) throw t[1]; return t[1]; }, trys: [], ops: [] }, f, y, t, g = Object.create((typeof Iterator === "function" ? Iterator : Object).prototype);
    return g.next = verb(0), g["throw"] = verb(1), g["return"] = verb(2), typeof Symbol === "function" && (g[Symbol.iterator] = function() { return this; }), g;
    function verb(n) { return function (v) { return step([n, v]); }; }
    function step(op) {
        if (f) throw new TypeError("Generator is already executing.");
        while (g && (g = 0, op[0] && (_ = 0)), _) try {
            if (f = 1, y && (t = op[0] & 2 ? y["return"] : op[0] ? y["throw"] || ((t = y["return"]) && t.call(y), 0) : y.next) && !(t = t.call(y, op[1])).done) return t;
            if (y = 0, t) op = [op[0] & 2, t.value];
            switch (op[0]) {
                case 0: case 1: t = op; break;
                case 4: _.label++; return { value: op[1], done: false };
                case 5: _.label++; y = op[1]; op = [0]; continue;
                case 7: op = _.ops.pop(); _.trys.pop(); continue;
                default:
                    if (!(t = _.trys, t = t.length > 0 && t[t.length - 1]) && (op[0] === 6 || op[0] === 2)) { _ = 0; continue; }
                    if (op[0] === 3 && (!t || (op[1] > t[0] && op[1] < t[3]))) { _.label = op[1]; break; }
                    if (op[0] === 6 && _.label < t[1]) { _.label = t[1]; t = op; break; }
                    if (t && _.label < t[2]) { _.label = t[2]; _.ops.push(op); break; }
                    if (t[2]) _.ops.pop();
                    _.trys.pop(); continue;
            }
            op = body.call(thisArg, _);
        } catch (e) { op = [6, e]; y = 0; } finally { f = t = 0; }
        if (op[0] & 5) throw op[1]; return { value: op[0] ? op[1] : void 0, done: true };
    }
};
var __spreadArray = (this && this.__spreadArray) || function (to, from, pack) {
    if (pack || arguments.length === 2) for (var i = 0, l = from.length, ar; i < l; i++) {
        if (ar || !(i in from)) {
            if (!ar) ar = Array.prototype.slice.call(from, 0, i);
            ar[i] = from[i];
        }
    }
    return to.concat(ar || Array.prototype.slice.call(from));
};
Object.defineProperty(exports, "__esModule", { value: true });
var fetch_1 = require("@libs/fetch");
var filterInputs_1 = require("@libs/filterInputs");
var novelStatus_1 = require("@libs/novelStatus");
var pluginError_1 = require("@libs/pluginError");
var cheerio_1 = require("cheerio");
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
var WEBVIEW_TIMEOUT_MS = 30000;
var PAGE_READY = '#content_wrapper_inner';
var GENRES = [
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
var FANDOM_SECTIONS = /^(?:anime|book|cartoon|comic|game|misc|movie|play|tv)\/[^/]+$/;
var FanFictionNetPlugin = /** @class */ (function () {
    function FanFictionNetPlugin() {
        var _this = this;
        this.id = 'fanfictionnet';
        this.name = 'FanFiction.net';
        this.icon = 'src/en/fanfictionnet/icon.png';
        this.site = 'https://www.fanfiction.net/';
        this.version = '1.0.0';
        this.resolveUrl = function (path, isNovel) {
            return "".concat(_this.site).concat(path).concat(isNovel ? '/1/' : '/');
        };
        this.filters = {
            fandom: {
                label: 'Fandom, as in its address (book/Harry-Potter)',
                value: '',
                type: filterInputs_1.FilterTypes.TextInput,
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
                type: filterInputs_1.FilterTypes.Picker,
            },
            rating: {
                label: 'Rating (needs a fandom)',
                value: '10',
                options: [
                    { label: 'All', value: '10' },
                    { label: 'K to T', value: '103' },
                    { label: 'M', value: '4' },
                ],
                type: filterInputs_1.FilterTypes.Picker,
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
                type: filterInputs_1.FilterTypes.Picker,
            },
            status: {
                label: 'Status (needs a fandom)',
                value: '',
                options: [
                    { label: 'All', value: '' },
                    { label: 'In progress', value: '1' },
                    { label: 'Complete', value: '2' },
                ],
                type: filterInputs_1.FilterTypes.Picker,
            },
        };
    }
    FanFictionNetPlugin.prototype.page = function (url) {
        return __awaiter(this, void 0, void 0, function () {
            var res, _a, $, response, html;
            return __generator(this, function (_b) {
                switch (_b.label) {
                    case 0:
                        if (!(typeof fetch_1.fetchViaWebview === 'function')) return [3 /*break*/, 2];
                        return [4 /*yield*/, (0, fetch_1.fetchViaWebview)(url, {
                                waitForSelector: PAGE_READY,
                                timeoutMs: WEBVIEW_TIMEOUT_MS,
                            })];
                    case 1:
                        _a = _b.sent();
                        return [3 /*break*/, 3];
                    case 2:
                        _a = undefined;
                        _b.label = 3;
                    case 3:
                        res = _a;
                        if (res && (res.ok || res.html)) {
                            (0, pluginError_1.assertNoChallenge)(res.html, url, url);
                            $ = (0, cheerio_1.load)(res.html);
                            if (!$(PAGE_READY).length) {
                                throw (0, pluginError_1.createPluginError)(pluginError_1.PluginError.InvalidResponse, {
                                    message: "FanFiction.net did not show its page in time: ".concat(url),
                                    url: url,
                                });
                            }
                            return [2 /*return*/, $];
                        }
                        return [4 /*yield*/, (0, fetch_1.fetchApi)(url)];
                    case 4:
                        response = _b.sent();
                        (0, pluginError_1.checkResponse)(response);
                        return [4 /*yield*/, response.text()];
                    case 5:
                        html = _b.sent();
                        (0, pluginError_1.assertNoChallenge)(html, url, response.url);
                        return [2 /*return*/, (0, cheerio_1.load)(html)];
                }
            });
        });
    };
    FanFictionNetPlugin.prototype.storyId = function (link) {
        var _a;
        return (_a = link === null || link === void 0 ? void 0 : link.match(/(?:^|\/)s\/(\d+)(?:[/?#]|$)/)) === null || _a === void 0 ? void 0 : _a[1];
    };
    FanFictionNetPlugin.prototype.absolute = function (src) {
        return src ? new URL(src, this.site).toString() : undefined;
    };
    FanFictionNetPlugin.prototype.stories = function ($) {
        var _this = this;
        var novels = [];
        var seen = new Set();
        $('.z-list').each(function (_, item) {
            var link = $(item).find('a.stitle').first();
            var id = _this.storyId(link.attr('href'));
            var name = link.text().trim();
            if (!id || !name || seen.has(id))
                return;
            seen.add(id);
            novels.push({
                name: name,
                path: "s/".concat(id),
                // `src` is a placeholder until the image is scrolled into view.
                cover: _this.absolute($(item).find('img.cimage').first().attr('data-original')),
            });
        });
        return novels;
    };
    /** Accepts `book/Harry-Potter` or the whole address of a fandom's page. */
    FanFictionNetPlugin.prototype.fandomPath = function (input) {
        var path = input
            .trim()
            .replace(/^https?:\/\/(?:www\.|m\.)?fanfiction\.net/i, '')
            .replace(/[?#].*$/, '')
            .replace(/^\/+|\/+$/g, '');
        if (path && !FANDOM_SECTIONS.test(path)) {
            throw (0, pluginError_1.createPluginError)(pluginError_1.PluginError.InvalidResponse, {
                message: 'Write the fandom the way its address does, such as book/Harry-Potter or anime/Naruto.',
            });
        }
        return path;
    };
    FanFictionNetPlugin.prototype.popularNovels = function (pageNo_1, _a) {
        return __awaiter(this, arguments, void 0, function (pageNo, _b) {
            var fandom, _c, params, _d;
            var _e, _f, _g, _h, _j;
            var showLatestNovels = _b.showLatestNovels, filters = _b.filters;
            return __generator(this, function (_k) {
                switch (_k.label) {
                    case 0:
                        fandom = this.fandomPath(((_e = filters === null || filters === void 0 ? void 0 : filters.fandom) === null || _e === void 0 ? void 0 : _e.value) || '');
                        if (!!fandom) return [3 /*break*/, 2];
                        // Without a fandom the site only offers "Just In", which is one page.
                        if (pageNo > 1)
                            return [2 /*return*/, []];
                        _c = this.stories;
                        return [4 /*yield*/, this.page("".concat(this.site, "j/0/2/0/"))];
                    case 1: return [2 /*return*/, _c.apply(this, [_k.sent()])];
                    case 2:
                        params = new URLSearchParams();
                        params.set('srt', showLatestNovels ? '1' : ((_f = filters === null || filters === void 0 ? void 0 : filters.sort) === null || _f === void 0 ? void 0 : _f.value) || '4');
                        params.set('r', ((_g = filters === null || filters === void 0 ? void 0 : filters.rating) === null || _g === void 0 ? void 0 : _g.value) || '10');
                        if ((_h = filters === null || filters === void 0 ? void 0 : filters.language) === null || _h === void 0 ? void 0 : _h.value)
                            params.set('lan', filters.language.value);
                        if ((_j = filters === null || filters === void 0 ? void 0 : filters.status) === null || _j === void 0 ? void 0 : _j.value)
                            params.set('s', filters.status.value);
                        params.set('p', String(pageNo));
                        _d = this.stories;
                        return [4 /*yield*/, this.page("".concat(this.site).concat(fandom, "/?").concat(params.toString()))];
                    case 3: return [2 /*return*/, _d.apply(this, [_k.sent()])];
                }
            });
        });
    };
    FanFictionNetPlugin.prototype.searchNovels = function (searchTerm, pageNo) {
        return __awaiter(this, void 0, void 0, function () {
            var term, id, novel, query, _a;
            return __generator(this, function (_b) {
                switch (_b.label) {
                    case 0:
                        term = searchTerm.trim();
                        if (!/fanfiction\.net\//i.test(term)) return [3 /*break*/, 2];
                        id = this.storyId(term);
                        if (!id || pageNo > 1)
                            return [2 /*return*/, []];
                        return [4 /*yield*/, this.parseNovel("s/".concat(id))];
                    case 1:
                        novel = _b.sent();
                        return [2 /*return*/, [{ name: novel.name, path: novel.path, cover: novel.cover }]];
                    case 2:
                        query = encodeURIComponent(term);
                        _a = this.stories;
                        return [4 /*yield*/, this.page("".concat(this.site, "search/?ready=1&type=story&keywords=").concat(query, "&ppage=").concat(pageNo))];
                    case 3: return [2 /*return*/, _a.apply(this, [_b.sent()])];
                }
            });
        });
    };
    FanFictionNetPlugin.prototype.storyPage = function (id, chapter, notFound) {
        return __awaiter(this, void 0, void 0, function () {
            var url, $, missing;
            return __generator(this, function (_a) {
                switch (_a.label) {
                    case 0:
                        url = "".concat(this.site, "s/").concat(id, "/").concat(chapter, "/");
                        return [4 /*yield*/, this.page(url)];
                    case 1:
                        $ = _a.sent();
                        if (!$('#storytext').length) {
                            missing = /story not found|unable to locate story|chapter not found/i.test($(PAGE_READY).text());
                            throw (0, pluginError_1.createPluginError)(missing ? notFound : pluginError_1.PluginError.InvalidResponse, missing ? { status: 404, url: url } : { url: url });
                        }
                        return [2 /*return*/, $];
                }
            });
        });
    };
    FanFictionNetPlugin.prototype.parseNovel = function (novelPath) {
        return __awaiter(this, void 0, void 0, function () {
            var id, $, profile, details, parts, isGenres, genres, fandom, novel, options, chapters, times, iso;
            return __generator(this, function (_a) {
                switch (_a.label) {
                    case 0:
                        id = this.storyId(novelPath);
                        if (!id) {
                            throw (0, pluginError_1.createPluginError)(pluginError_1.PluginError.NovelNotFound, { url: novelPath });
                        }
                        return [4 /*yield*/, this.storyPage(id, '1', pluginError_1.PluginError.NovelNotFound)];
                    case 1:
                        $ = _a.sent();
                        profile = $('#profile_top');
                        details = profile.find('span.xgray').first();
                        parts = details
                            .text()
                            .split(/\s+-\s+/)
                            .map(function (part) { return part.trim(); });
                        isGenres = function (part) {
                            return part
                                .replace('Hurt/Comfort', 'Hurt-Comfort')
                                .split('/')
                                .every(function (genre) {
                                return GENRES.indexOf(genre.replace('Hurt-Comfort', 'Hurt/Comfort')) !==
                                    -1;
                            });
                        };
                        genres = parts[2] && isGenres(parts[2]) ? parts[2] : '';
                        fandom = $('#pre_story_links a').last().text().trim();
                        novel = {
                            path: "s/".concat(id),
                            name: profile.find('b.xcontrast_txt').first().text().trim() || 'Untitled',
                            author: profile.find('a[href^="/u/"]').first().text().trim(),
                            cover: this.absolute(profile.find('img.cimage').first().attr('data-original') ||
                                $('img.lazy.cimage').first().attr('data-original')),
                            summary: profile.find('div.xcontrast_txt').first().text().trim(),
                            status: parts.some(function (part) { return /^Status:\s*Complete/i.test(part); })
                                ? novelStatus_1.NovelStatus.Completed
                                : novelStatus_1.NovelStatus.Ongoing,
                            genres: __spreadArray([
                                fandom
                            ], genres
                                .replace('Hurt/Comfort', 'Hurt-Comfort')
                                .split('/')
                                .map(function (genre) { return genre.replace('Hurt-Comfort', 'Hurt/Comfort'); }), true).filter(Boolean)
                                .join(', '),
                        };
                        options = $('select[name="chapter"]').first().find('option');
                        chapters = [];
                        options.each(function (_, option) {
                            var number = parseInt($(option).attr('value') || '', 10);
                            if (isNaN(number))
                                return;
                            chapters.push({
                                name: $(option).text().trim() || "Chapter ".concat(number),
                                path: "s/".concat(id, "/").concat(number),
                                chapterNumber: number,
                            });
                        });
                        if (!chapters.length) {
                            chapters.push({ name: novel.name, path: "s/".concat(id, "/1"), chapterNumber: 1 });
                        }
                        times = details
                            .find('span[data-xutime]')
                            .map(function (_, el) { return parseInt($(el).attr('data-xutime') || '', 10); })
                            .toArray()
                            .filter(function (time) { return !isNaN(time); });
                        if (times.length) {
                            iso = function (time) { return new Date(time * 1000).toISOString(); };
                            chapters[0].releaseTime = iso(Math.min.apply(Math, times));
                            chapters[chapters.length - 1].releaseTime = iso(Math.max.apply(Math, times));
                        }
                        novel.chapters = chapters;
                        return [2 /*return*/, novel];
                }
            });
        });
    };
    FanFictionNetPlugin.prototype.parseChapter = function (chapterPath) {
        return __awaiter(this, void 0, void 0, function () {
            var id, number, $, text;
            var _a;
            return __generator(this, function (_b) {
                switch (_b.label) {
                    case 0:
                        id = this.storyId(chapterPath);
                        number = (_a = chapterPath.match(/s\/\d+\/(\d+)/)) === null || _a === void 0 ? void 0 : _a[1];
                        if (!id || !number) {
                            throw (0, pluginError_1.createPluginError)(pluginError_1.PluginError.ChapterNotFound, {
                                url: chapterPath,
                            });
                        }
                        return [4 /*yield*/, this.storyPage(id, number, pluginError_1.PluginError.ChapterNotFound)];
                    case 1:
                        $ = _b.sent();
                        text = $('#storytext').first();
                        text
                            .find('script, style, ins, iframe, .google-auto-placed, .adsbygoogle')
                            .remove();
                        if (!text.text().trim() && !text.find('img').length) {
                            throw (0, pluginError_1.createPluginError)(pluginError_1.PluginError.EmptyContent);
                        }
                        return [2 /*return*/, text.html() || ''];
                }
            });
        });
    };
    return FanFictionNetPlugin;
}());
exports.default = new FanFictionNetPlugin();
