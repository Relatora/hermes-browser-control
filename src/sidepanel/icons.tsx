/** Line icons on a 20-unit grid. They are decoration: the button around them carries the name. */

function icon(path: string) {
  return () => (
    <svg class="icon" viewBox="0 0 20 20" aria-hidden="true">
      <path d={path} />
    </svg>
  );
}

export const PlusIcon = icon('M10 4v12M4 10h12');
export const BackIcon = icon('M12.5 4.5 7 10l5.5 5.5');
export const SettingsIcon = icon('M3 6h8M15 6h2M3 14h2M9 14h8M11 4v4h4V4zM5 12v4h4v-4z');
export const SendIcon = icon('M10 16V4M4.5 9.5 10 4l5.5 5.5');
export const StopIcon = icon('M6 6h8v8H6z');

/** The pointer from the logo. It marks where the agent is. */
export const PointerIcon = () => (
  <svg class="pointer" viewBox="0 0 20 20" aria-hidden="true">
    <path d="M5 2 17 11.5l-5.6.8L8.6 18Z" />
  </svg>
);
