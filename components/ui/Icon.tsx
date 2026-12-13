// Small line icons, drawn by hand for this project.
const PATHS: Record<string, React.ReactNode> = {
  scroll: (
    <>
      <path d="M6 4h10a2 2 0 0 1 2 2v12a2 2 0 0 0 2 2H8a2 2 0 0 1-2-2V4z" />
      <path d="M6 4a2 2 0 0 0-2 2v1h2M10 9h5M10 12h5M10 15h3" />
    </>
  ),
  web: (
    <>
      <circle cx="6" cy="7" r="2" />
      <circle cx="18" cy="6" r="2" />
      <circle cx="12" cy="17" r="2.2" />
      <circle cx="19" cy="15" r="1.5" />
      <path d="M8 7.5l8-1.2M7 9l4 6.2M17 7.6l-4 7.6M14.2 16.6l3.4-1.2" />
    </>
  ),
  flame: <path d="M12 21c-3.5 0-6-2.4-6-5.6 0-3.3 2.6-5 3.6-8.4.8 1.6 1.4 2.6 2.6 3.2.3-2.2 1.2-4.4 3-6.2.2 3.6 2.8 5.6 2.8 9.6 0 4.4-2.7 7.4-6 7.4z" />,
  star: <path d="M12 3l2.2 5.6L20 9.3l-4.5 3.8 1.5 5.9L12 15.8 7 19l1.5-5.9L4 9.3l5.8-.7z" />,
  map: (
    <>
      <path d="M3 6l6-2 6 2 6-2v14l-6 2-6-2-6 2z" />
      <path d="M9 4v14M15 6v14" />
    </>
  ),
  sound: (
    <>
      <path d="M4 10h3l5-4v12l-5-4H4z" />
      <path d="M16 9a4 4 0 0 1 0 6M18.5 6.5a7.5 7.5 0 0 1 0 11" />
    </>
  ),
  mute: (
    <>
      <path d="M4 10h3l5-4v12l-5-4H4z" />
      <path d="M16 10l4 4M20 10l-4 4" />
    </>
  ),
  expand: <path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5" />,
  eye: (
    <>
      <path d="M2 12s3.6-6 10-6 10 6 10 6-3.6 6-10 6S2 12 2 12z" />
      <circle cx="12" cy="12" r="2.6" />
    </>
  ),
  eyeoff: (
    <>
      <path d="M2 12s3.6-6 10-6c2 0 3.7.6 5 1.4M22 12s-3.6 6-10 6c-2 0-3.7-.6-5-1.4" />
      <path d="M4 20L20 4" />
    </>
  ),
  walk: (
    <>
      <path d="M8.5 3.5c1.6 0 2.4 1.6 2.4 3.6 0 2.4-1 3.9-2.4 3.9S6 9.6 6 7.3C6 5.2 6.9 3.5 8.5 3.5zM6.7 13.2h3.6l-.4 2.6c-.2 1.2-1 1.8-1.6 1.8s-1.5-.7-1.6-1.8z" />
      <path d="M15.5 7.5c1.6 0 2.5 1.7 2.5 3.8 0 2.3-1.1 3.7-2.5 3.7s-2.4-1.4-2.4-3.7c0-2.1.8-3.8 2.4-3.8zM13.7 17.2h3.6l-.4 2.5c-.2 1.2-1 1.8-1.6 1.8s-1.4-.6-1.6-1.8z" />
    </>
  ),
  follow: (
    <>
      <circle cx="12" cy="12" r="3" />
      <path d="M12 2v4M12 18v4M2 12h4M18 12h4" />
    </>
  ),
};

export function Icon({ name }: { name: string }) {
  return (
    <svg viewBox="0 0 24 24" aria-hidden>
      {PATHS[name]}
    </svg>
  );
}
