import {
  Archive,
  File,
  FileText,
  Film,
  Folder,
  Image as ImageIcon,
  Music,
  FileSpreadsheet,
  Presentation,
  FileType2,
} from 'lucide-react';
import { useState, useId } from 'react';
import type { Kind } from '@/lib/api';
import { cn, extOf } from '@/lib/utils';

// Every type is a shade of the brand colour (#5A4FCF), nudged in hue so types stay tellable apart.
const STYLE: Record<Kind, string> = {
  folder: 'from-[#7D74E6] to-[#4A40C0]',
  image: 'from-[#9C74E4] to-[#6A48C8]',
  video: 'from-[#6F8DF0] to-[#4D52C9]',
  audio: 'from-[#83A2F2] to-[#5A6BD3]',
  pdf: 'from-[#B072DC] to-[#7A42BF]',
  text: 'from-[#8E8BBE] to-[#58548A]',
  doc: 'from-[#7598F2] to-[#4C60CB]',
  archive: 'from-[#A585DA] to-[#6748AE]',
  other: 'from-[#7D7A9F] to-[#4B4869]',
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
}: {
  kind: Kind;
  name: string;
  thumb?: string | null;
  className?: string;
  size?: 'sm' | 'md' | 'lg';
}) {
  const [failed, setFailed] = useState(false);
  const Icon = iconFor(kind, name);
  const dims = size === 'sm' ? 'size-8 rounded-[9px] [&_svg]:size-4' : size === 'lg' ? 'size-14 rounded-2xl [&_svg]:size-6' : 'size-10 rounded-xl [&_svg]:size-[18px]';
  if (thumb && !failed && (kind === 'image' || kind === 'video')) {
    return (
      <span className={cn('relative block shrink-0 overflow-hidden bg-white/5', dims, className)}>
        <img src={thumb} alt="" loading="lazy" decoding="async" className="size-full object-cover" onError={() => setFailed(true)} />
        {kind === 'video' && (
          <span className="absolute bottom-0.5 right-0.5 grid size-4 place-items-center rounded-[5px] bg-black/60 [&_svg]:!size-2.5">
            <Film className="text-white" />
          </span>
        )}
      </span>
    );
  }
  return (
    <span className={cn('grid shrink-0 place-items-center bg-gradient-to-br text-white shadow-[inset_0_1px_0_rgba(255,255,255,0.25)]', STYLE[kind], dims, className)}>
      <Icon strokeWidth={2} />
    </span>
  );
}

/** Aurora's mark: "my own cloud" — a cloud with a disk bay in it, on an indigo tile (same drawing as web/public/favicon.svg). */
export function LogoMark({ className }: { className?: string }) {
  const id = useId();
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
      <span className="grid size-9 shrink-0 overflow-hidden rounded-[11px] shadow-[0_6px_18px_rgba(46,42,134,0.35)]">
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
