const icons = {
  folder: 'M3 19V5h7l2 3h9v11z M3 11h18',
  copy: 'M9 9h11v12H9z M5 16H3V3h12v2',
  magic: 'M3 21l12-12-3-3L0 18z M18 2v5m-2.5-2.5h5M18 14v7m-3.5-3.5h7M5 3v5M2.5 5.5h5',
  pen: 'M4 20l1-5L17 3l4 4L9 19z M14 6l4 4',
  split: 'M3 4h18v16H3z M12 4v16',
  check: 'M4 12l5 5L20 6',
  clock: 'M12 3a9 9 0 1 1 0 18 9 9 0 0 1 0-18M12 7v5l3 2',
  chip: 'M5 5h14v14H5z M9 9h6v6H9z M9 2v3m6-3v3M9 19v3m6-3v3M2 9h3m-3 6h3m14-6h3m-3 6h3',
  trash: 'M4 6h16M9 6V3h6v3M6 6l1 15h10l1-15M10 10v7m4-7v7',
  stop: 'M5 5h14v14H5z',
}

export function Icon({ name }: { name: keyof typeof icons }) {
  return (
    <svg
      width="17"
      height="17"
      viewBox="0 0 24 24"
      aria-hidden="true"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.7"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d={icons[name]} />
    </svg>
  )
}
