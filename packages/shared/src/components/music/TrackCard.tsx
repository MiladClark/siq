import { AudioLines, Heart } from "lucide-react";
import KitCover from "./siqotify/kit/kit-cover";
import s from "./track-card.module.css";

type TrackCardProps = {
  title: string;
  artist?: string;
  by?: string;
  cover?: string;
  liked?: boolean;
  onLike?: () => void;
  onArtist?: () => void;
};

/** The web preview and the installed player share the same cover, type and controls. */
export function TrackCard({ title, artist, by, cover, liked, onLike, onArtist }: TrackCardProps) {
  const heart = <Heart aria-hidden size={19} fill={liked ? "currentColor" : "none"} />;
  return <div className={s.card} dir="ltr">
    <div className={s.art}>
      <KitCover src={cover} priority>
        <span className={s.orbit}><AudioLines aria-hidden/></span>
      </KitCover>
    </div>
    <div className={s.info}>
      <div>
        <strong dir="auto" title={title}>{title}</strong>
        <div className={s.details}>
          {artist && (onArtist
            ? <button type="button" onClick={onArtist} dir="auto" title={artist}>{artist}</button>
            : <span dir="auto">{artist}</span>)}
          {by && <span>Added by <bdi>{by}</bdi></span>}
        </div>
      </div>
      {onLike ? <button type="button" className={s.like} onClick={onLike} aria-pressed={!!liked}
        aria-label={liked ? "Remove from favorites" : "Add to favorites"}>{heart}</button> : heart}
    </div>
  </div>;
}
