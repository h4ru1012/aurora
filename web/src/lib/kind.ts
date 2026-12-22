import type { Kind } from './api';
import { extOf } from './utils';

// Mirrors server/files.ts so the UI can show a type before the server knows the file.
const EXT: Record<string, Kind> = {};
const add = (kind: Kind, list: string) => list.split(' ').forEach((e) => (EXT[e] = kind));
add('image', 'jpg jpeg png gif webp avif heic heif bmp tif tiff svg');
add('video', 'mp4 m4v mov mkv webm avi wmv flv ts mts m2ts 3gp mpg mpeg');
add('audio', 'mp3 m4a aac flac wav ogg opus wma');
add('pdf', 'pdf');
add('text', 'txt md log csv json xml yml yaml ini conf srt vtt js ts tsx jsx css html py sh');
add('archive', 'zip 7z rar tar gz tgz bz2 xz');
add('doc', 'doc docx xls xlsx ppt pptx hwp hwpx key pages numbers');

export const kindFromName = (name: string): Kind => EXT[extOf(name)] ?? 'other';

/** Kinds the preview overlay can show. */
export const PREVIEWABLE: Kind[] = ['image', 'video', 'audio', 'pdf', 'text'];

/** Files the system leaves in folders by itself: nobody means to send them. */
export const isJunk = (name: string) => /^(\.DS_Store|Thumbs\.db|desktop\.ini|\.localized|\._.*)$/i.test(name);
