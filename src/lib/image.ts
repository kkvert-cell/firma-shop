// Prom.ua supports size-limited public and signed thumbnail URLs.
// Signed originals <token>=/<id>_<name> were tested against the CDN:
// keeping the token and adding _w<size>_h<size> serves a smaller image.
// SmartImage retains the unchanged original URL as its fallback.
const PROM = /^https:\/\/images\.prom\.ua\/((?:og_[^/]*\/)?(?:[A-Za-z0-9_-]{16,}=\/)?)(\d+)_(?!w\d+_h\d+_)([^?#]+)(\?[^#]*)?$/;
export function thumb(url: string, size: number): string {
  if (!Number.isInteger(size) || size < 80 || size > 2048) return url;
  const match = url.match(PROM);
  if (!match) return url;
  return 'https://images.prom.ua/' + match[1] + match[2]
    + '_w' + size + '_h' + size + '_' + match[3] + (match[4] ?? '');
}
