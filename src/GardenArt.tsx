export default function GardenArt() {
  return (
    <svg
      className="garden-art"
      viewBox="0 0 140 90"
      aria-hidden="true"
      focusable="false"
      fill="none"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <g stroke="var(--sage-dark)" strokeWidth="2.8">
        <path d="M9 69Q64 85 130 62M101 70Q112 65 118 51" />
        <path d="M105 17Q110 21 108 28M111 9Q122 16 118 29" />
      </g>
      <g fill="var(--sage-dark)">
        <path d="M24 73Q4 72 3 52Q22 54 24 73M40 75Q27 91 11 83Q22 71 40 75" />
        <path d="M108 65Q95 64 96 49Q110 52 108 65M113 67Q125 60 138 70Q126 79 113 67" />
      </g>
      <path
        d="M119 41C122 31 132 37 127 45C139 44 136 56 127 53C131 63 118 65 119 55C110 63 104 52 114 49C102 44 110 35 119 41Z"
        fill="var(--petal, var(--surface))"
      />
      <circle cx="121" cy="48" r="4.2" fill="var(--accent-warm)" />
      <path
        d="M55 60L53 76H57M69 60L71 75H75"
        stroke="var(--ink)"
        strokeWidth="2.7"
      />
      <path
        d="M84 26L97 19L90 29L98 32L85 36Z"
        fill="var(--accent-warm)"
        stroke="var(--ink)"
        strokeWidth="1.6"
      />
      <path
        d="M14 31Q34 42 48 23Q56 13 67 13C59 4 72 1 73 13C75 3 84 7 79 16C97 28 91 63 69 67C48 72 26 60 14 31Z"
        fill="var(--accent-warm-soft)"
        stroke="var(--ink)"
        strokeWidth="2"
      />
      <path
        d="M44 60C55 59 57 49 73 45Q82 43 88 36C88 59 69 76 44 60"
        fill="var(--surface)"
      />
      <path
        d="M66 39C64 56 41 61 29 41C42 47 52 30 66 39Z"
        fill="var(--sage-dark)"
      />
      <path d="M44 46Q50 47 55 43" stroke="var(--app-bg)" strokeWidth="1.9" />
      <ellipse cx="68.5" cy="34" rx="4.7" ry="2.8" fill="var(--accent-warm)" />
      <circle cx="76" cy="26" r="3.5" fill="var(--ink)" />
      <circle cx="77" cy="25" r="1" fill="var(--surface)" />
    </svg>
  )
}
