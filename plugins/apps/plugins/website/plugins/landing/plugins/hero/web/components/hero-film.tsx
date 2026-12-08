import { useRef, useState } from "react";
import { Center } from "@plugins/primitives/plugins/css/plugins/center/web";
import { Text } from "@plugins/primitives/plugins/css/plugins/text/web";
import { Loading } from "@plugins/primitives/plugins/loading/web";
import { useAssetSrc } from "@plugins/infra/plugins/endpoints/web";
import { MediaPlayer } from "@plugins/media/plugins/player/web";
import { track } from "@plugins/apps/plugins/deploy/plugins/analytics/plugins/collect/web";
import { showcaseFilm } from "@plugins/apps/plugins/website/plugins/media/core";
import { landingPane } from "@plugins/apps/plugins/website/plugins/shell/web";
import { useRevealOnActive } from "@plugins/primitives/plugins/dom/plugins/scroll-reveal/web";
import { prefersReducedMotion } from "@plugins/primitives/plugins/css/plugins/motion/web";
import "./hero-film.css";

/** The film's box: a 16:9 frame of that width. */
const FRAME = "w-full aspect-video rounded-xl";

/** The landing page's `;film=` value that opens it on the film, playing. */
const PLAY_FILM = "play";

/**
 * The showcase film, between the lede and the properties: the poster (a frame
 * of the film's desktop) with the player's own big play button, then the
 * themed player. Its bytes are the website-media mirror's (`apps/website/media`),
 * never git.
 *
 * The poster is decoration: until it resolves (or if it cannot) the player
 * shows the film's first frame instead, so only the film's own state is
 * rendered as one.
 *
 * Opened as `;film=play` (the README's Watch the film link), the page scrolls
 * the film to the middle of the screen and plays it — muted where the browser
 * refuses sound to a visitor who has not clicked on the page yet.
 *
 * Playing, the film goes **theater**: it grows (animated) from the band's
 * column to a wide frame that fits the window (`hero-film.css`), while the page
 * scrolls to centre that final frame on the screen. Nothing else on the page
 * changes; it shrinks back to the column when the film ends. A pause keeps it
 * wide: the visitor is still watching.
 */
export function HeroFilm() {
  const { film } = landingPane.useParams();
  const playFilm = film === PLAY_FILM;
  const [theater, setTheater] = useState(false);
  const revealRef = useRevealOnActive(playFilm, {
    revealOnMount: true,
    block: "center",
  });
  // Scrolls on the theater transition only, to the film's final box — the
  // film itself is still growing, so centring it would land off-centre.
  const theaterRef = useRevealOnActive(theater, {
    block: "center",
    behavior: prefersReducedMotion() ? "auto" : "smooth",
  });
  return (
    <div
      ref={revealRef}
      className="website-hero-film"
      data-theater={theater || undefined}
    >
      <div ref={theaterRef} className="website-hero-film-target" aria-hidden />
      <FilmPlayer
        autoPlay={playFilm}
        onPlay={() => setTheater(true)}
        onEnded={() => setTheater(false)}
      />
    </div>
  );
}

function FilmPlayer({
  autoPlay,
  onPlay,
  onEnded,
}: {
  autoPlay: boolean;
  onPlay(): void;
  onEnded(): void;
}) {
  const video = useAssetSrc(showcaseFilm.video);
  const poster = useAssetSrc(showcaseFilm.poster);
  const [failed, setFailed] = useState<string | null>(null);
  // The first play only: a pause and resume is the same viewing.
  const played = useRef(false);

  if (video.kind === "loading")
    return <Loading variant="block" className={FRAME} />;
  if (video.kind !== "ready") return <FilmProblem message={video.message} />;
  if (failed !== null) return <FilmProblem message={failed} />;
  return (
    <MediaPlayer
      kind="video"
      src={video.src}
      keep="hero-film"
      poster={poster.kind === "ready" ? poster.src : undefined}
      label={showcaseFilm.label}
      autoPlay={autoPlay}
      onPlay={() => {
        onPlay();
        if (played.current) return;
        played.current = true;
        track("hero_film_play");
      }}
      onEnded={onEnded}
      onError={(error) =>
        setFailed(
          `The film could not be played${error?.message ? `: ${error.message}` : "."}`,
        )
      }
      className={FRAME}
    />
  );
}

/** What stands in the film's frame when it cannot be shown, saying why. */
function FilmProblem({ message }: { message: string }) {
  return (
    <Center className={`${FRAME} border border-border`}>
      <Text tone="muted">{message}</Text>
    </Center>
  );
}
