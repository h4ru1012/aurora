import {
  Archive,
  File,
  FileText,
  Film,
  Folder,
  FolderUser,
  Image as ImageIcon,
  Music,
  FileSpreadsheet,
  Presentation,
  FileType2,
  Globe,
  HardDriveDownload,
} from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import { useState, useId } from 'react';
import type { Kind } from '@/lib/api';
import { cn, extOf } from '@/lib/utils';
import { imgLoaded } from '@/lib/motion';

// A soft tile per type, so types stay tellable apart at a glance. Folders are a plain indigo folder.
const STYLE: Record<Kind, string> = {
  folder: 'text-primary-light [&_svg]:fill-current [&_svg]:[fill-opacity:0.18]',
  image: 'bg-[#a855f7]/12 text-[#9333ea] dark:text-[#c084fc]',
  video: 'bg-[#6366f1]/12 text-[#4f46e5] dark:text-[#a5b4fc]',
  audio: 'bg-[#ec4899]/12 text-[#db2777] dark:text-[#f9a8d4]',
  pdf: 'bg-[#ef4444]/12 text-[#dc2626] dark:text-[#fca5a5]',
  text: 'bg-tint/[0.06] text-muted-foreground',
  doc: 'bg-[#3b82f6]/12 text-[#2563eb] dark:text-[#93c5fd]',
  archive: 'bg-[#f59e0b]/14 text-[#d97706] dark:text-[#fcd34d]',
  other: 'bg-tint/[0.06] text-muted-foreground',
};
const SHEET = 'bg-[#16a34a]/12 text-[#16a34a] dark:text-[#86efac]';

/**
 * A folder whose name says what it holds gets that kind's colour tile and icon (사진 → pink photo,
 * 영상 → orange film, …). Folders don't carry a type, so this is a guess from the name; others stay the indigo folder.
 */
// Korean words match anywhere in the name; English ones only as a whole word ("My Docs", "photos_2025"),
// so names like "DoctorMoon" or "Clipper" stay plain folders.
const en = (words: string) => new RegExp(`(?<![a-z])(?:${words})s?(?![a-z])`, 'i');
const FOLDER_KINDS: { ko: RegExp; en: RegExp; icon: LucideIcon; tone: string }[] = [
  { ko: /사진|이미지|그림|카메라|앨범/, en: en('photo|picture|image|camera|album|dcim'), icon: ImageIcon, tone: 'bg-[#ec4899]/12 text-[#db2777] dark:text-[#f9a8d4]' },
  { ko: /영상|동영상|비디오|영화|드라마|애니/, en: en('video|movie|film|clip'), icon: Film, tone: 'bg-[#f97316]/13 text-[#ea580c] dark:text-[#fdba74]' },
  { ko: /음악|노래|음원/, en: en('music|audio|song'), icon: Music, tone: 'bg-[#a855f7]/12 text-[#9333ea] dark:text-[#d8b4fe]' },
  { ko: /문서|서류|자료|과제|보고서/, en: en('doc|document|paper|office'), icon: FileText, tone: 'bg-[#3b82f6]/12 text-[#2563eb] dark:text-[#93c5fd]' },
  { ko: /공개|공유/, en: /^cdn$|(?<![a-z])(?:public|share)s?(?![a-z])/i, icon: Globe, tone: 'bg-[#14b8a6]/13 text-[#0d9488] dark:text-[#5eead4]' },
  { ko: /백업|압축|다운로드|받은/, en: en('backup|archive|download'), icon: HardDriveDownload, tone: 'bg-[#f59e0b]/14 text-[#d97706] dark:text-[#fcd34d]' },
];
export const folderKind = (name: string) => {
  // "MyPhotos" reads as "My Photos": a small letter followed by a capital starts a new word.
  const words = name.replace(/([a-z])([A-Z])/g, '$1 $2');
  return FOLDER_KINDS.find((k) => k.ko.test(name) || k.en.test(words)) ?? null;
};

function iconFor(kind: Kind, name: string) {
  const ext = extOf(name);
  switch (kind) {
    case 'folder':
      return Folder;
    case 'image':
      return ImageIcon;
    case 'video':
      return Film;
    case 'audio':
      return Music;
    case 'pdf':
      return FileType2;
    case 'text':
      return FileText;
    case 'archive':
      return Archive;
    case 'doc':
      return ext.startsWith('xls') || ext === 'numbers' ? FileSpreadsheet : ext.startsWith('ppt') || ext === 'key' ? Presentation : FileText;
    default:
      return File;
  }
}

/** Gradient chip with a type icon; optionally shows a thumbnail instead. */
export function FileIcon({
  kind,
  name,
  thumb,
  className,
  size = 'md',
  member,
}: {
  kind: Kind;
  name: string;
  thumb?: string | null;
  className?: string;
  size?: 'sm' | 'md' | 'lg';
  /** A member's own 컨테이너: a folder with a person on it (and no guessing from the name, which is the member's). */
  member?: boolean;
}) {
  const [failed, setFailed] = useState(false);
  const fk = kind === 'folder' && !member ? folderKind(name) : null;
  const Icon = kind === 'folder' && member ? FolderUser : (fk?.icon ?? iconFor(kind, name));
  const folder = kind === 'folder' && !fk;
  // Whole class names (Tailwind only finds classes written out in full).
  const dims =
    size === 'sm'
      ? cn('size-7 rounded-md', folder ? '[&_svg]:size-5' : '[&_svg]:size-4')
      : size === 'lg'
        ? cn('size-14 rounded-xl', folder ? '[&_svg]:size-10' : '[&_svg]:size-7')
        : cn('size-9 rounded-lg', folder ? '[&_svg]:size-6' : '[&_svg]:size-[18px]');
  const ext = extOf(name);
  const sheet = kind === 'doc' && (ext.startsWith('xls') || ext === 'numbers' || ext === 'csv');
  if (thumb && !failed && (kind === 'image' || kind === 'video')) {
    return (
      <span className={cn('relative block shrink-0 overflow-hidden bg-tint/5', dims, className)}>
        <img src={thumb} alt="" loading="lazy" decoding="async" className="img-in size-full object-cover" onLoad={imgLoaded} onError={() => setFailed(true)} />
        {kind === 'video' && (
          <span className="absolute bottom-0.5 right-0.5 grid size-4 place-items-center rounded-[5px] bg-black/60 [&_svg]:!size-2.5">
            <Film className="text-white" />
          </span>
        )}
      </span>
    );
  }
  return (
    <span className={cn('pop-icon grid shrink-0 place-items-center', fk ? fk.tone : sheet ? SHEET : STYLE[kind], dims, className)}>
      <Icon strokeWidth={1.9} />
    </span>
  );
}

/** Aurora's mark: "my own cloud" — a cloud with a disk bay in it, on an indigo tile (same drawing as web/public/favicon.svg). */
export function LogoMark({ className }: { className?: string }) {
  // useId() can hold characters (« » :) that some browsers dislike in url(#…); keep letters and digits only.
  const id = 'aurora-mark-' + useId().replace(/[^a-zA-Z0-9]/g, '');
  return (
    <svg viewBox="0 0 64 64" className={className} aria-hidden="true">
      <defs>
        <linearGradient id={id} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#5b55f0" />
          <stop offset="1" stopColor="#2e2a86" />
        </linearGradient>
      </defs>
      <rect width="64" height="64" fill={`url(#${id})`} />
      <path d="M20.5 47a10.5 10.5 0 0 1-1.6-20.9A13.5 13.5 0 0 1 44.6 23a10.5 10.5 0 0 1 .4 24Z" fill="#fff" />
      <rect x="22" y="34" width="20" height="6" rx="2" fill="#c7d2fe" />
      <circle cx="38" cy="37" r="1.5" fill="#14b8a6" />
    </svg>
  );
}

export function Logo({ className, name = 'Aurora' }: { className?: string; name?: string }) {
  return (
    <span className={cn('flex items-center gap-2.5', className)}>
      <span className="logo-shine grid size-9 shrink-0 overflow-hidden rounded-[11px] shadow-[0_6px_18px_rgba(46,42,134,0.35)]">
        <LogoMark className="size-full" />
      </span>
      <span className="text-[17px] font-bold tracking-tight">{name}</span>
    </span>
  );
}

export const KIND_LABEL: Record<Kind, string> = {
  folder: '폴더',
  image: '사진',
  video: '영상',
  audio: '음악',
  pdf: 'PDF',
  text: '텍스트',
  doc: '문서',
  archive: '압축 파일',
  other: '파일',
};
