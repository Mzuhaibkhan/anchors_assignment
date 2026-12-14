export default function Logo({ color = 'var(--base-300)', className = '' }) {
  return (
    <svg
      width="500"
      height="500"
      viewBox="0 0 500 500"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={className}
      aria-hidden="true"
    >
      <path
        d="M500 0V145H325V500H175V145H0V0H500Z"
        fill={color}
      />
      <rect x="0" y="210" width="115" height="115" fill={color} opacity="0.45" />
      <rect x="385" y="210" width="115" height="115" fill={color} opacity="0.45" />
      <rect x="0" y="385" width="115" height="115" fill={color} />
      <rect x="385" y="385" width="115" height="115" fill={color} />
    </svg>
  );
}
