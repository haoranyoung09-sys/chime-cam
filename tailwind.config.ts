import type { Config } from 'tailwindcss';

export default {
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  darkMode: 'media',
  theme: {
    extend: {
      colors: {
        // Refined Apple-inspired neutral monochrome scale
        ink: {
          50: '#F7F7F9',
          100: '#EFEFF3',
          200: '#E2E2E8',
          300: '#C9CAD3',
          400: '#9899A6',
          500: '#6E6F7B',
          600: '#4E4F59',
          700: '#35363E',
          800: '#202127',
          900: '#141519',
          950: '#09090C',
        },
        // Single restrained optical accent matching the ChimeCam chime dot
        chime: {
          400: '#FF6B4A',
          500: '#FF5430',
          600: '#E5401E',
        },
      },
      fontFamily: {
        sans: [
          '-apple-system',
          'BlinkMacSystemFont',
          '"SF Pro Text"',
          '"SF Pro Display"',
          '"PingFang SC"',
          '"Hiragino Sans GB"',
          '"Microsoft YaHei"',
          'system-ui',
          'sans-serif',
        ],
        mono: [
          '"SF Mono"',
          'ui-monospace',
          'SFMono-Regular',
          'Menlo',
          'Monaco',
          'Consolas',
          'monospace',
        ],
      },
      keyframes: {
        'fade-in-up': {
          '0%': { opacity: '0', transform: 'translateY(-6px) scale(0.985)' },
          '100%': { opacity: '1', transform: 'translateY(0) scale(1)' },
        },
        'slide-up': {
          '0%': { opacity: '0', transform: 'translateY(24px) scale(0.99)' },
          '100%': { opacity: '1', transform: 'translateY(0) scale(1)' },
        },
      },
      animation: {
        'fade-in-up': 'fade-in-up 0.32s cubic-bezier(0.2, 0.8, 0.2, 1) forwards',
        'slide-up': 'slide-up 0.3s cubic-bezier(0.2, 0.8, 0.2, 1) forwards',
      },
    },
  },
  plugins: [],
} satisfies Config;
