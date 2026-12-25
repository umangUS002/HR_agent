/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      fontFamily: {
        pixel: ['"Silkscreen"', 'monospace'],
        sans: ['"DM Sans"', 'ui-sans-serif', 'system-ui', 'sans-serif'],
        mono: ['"IBM Plex Mono"', 'ui-monospace', 'SFMono-Regular', 'monospace'],
      },
      colors: {
        ink: '#2d2219',
        oak: {
          DEFAULT: '#5c3d28',
          dark: '#3a2416',
          light: '#7c553a',
        },
        parchment: {
          DEFAULT: '#f2ead3',
          deep: '#e6dcc2',
          slot: '#d9ceb0',
          paper: '#fffaf0',
        },
        grass: {
          DEFAULT: '#4e9f3d',
          light: '#74c365',
          dark: '#2e6e22',
          soft: '#d4f5d0',
        },
        diamond: {
          DEFAULT: '#2ea9c9',
          light: '#6ad8f5',
          dark: '#1c6d8c',
          soft: '#c7f0ff',
        },
        gold: {
          DEFAULT: '#e8a825',
          light: '#ffe27a',
          dark: '#9e6b00',
          soft: '#fff1b5',
        },
        redstone: {
          DEFAULT: '#d93838',
          light: '#ff7070',
          dark: '#8c1d1d',
          soft: '#ffd6d6',
        },
        amethyst: {
          DEFAULT: '#7a49c9',
          light: '#b088f2',
          dark: '#4d288a',
          soft: '#e8dbff',
        },
      },
      boxShadow: {
        voxel: '4px 4px 0 0 #2d2219',
        'voxel-sm': '2px 2px 0 0 #2d2219',
        'voxel-lg': '6px 6px 0 0 #2d2219',
      },
    },
  },
  plugins: [],
};
