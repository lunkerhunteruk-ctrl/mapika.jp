/** @type {import('tailwindcss').Config} */
export default {
  content: [
    "./index.html",
    "./src/**/*.{js,ts,jsx,tsx}",
  ],
  theme: {
    extend: {
      colors: {
        // Override emerald to use Mapika brand green
        emerald: {
          50: '#E8F9E8',
          100: '#D1F3D1',
          200: '#A3E7A3',
          300: '#75DB75',
          400: '#47CF47',
          500: '#00BF00',  // Brand green
          600: '#00A000',  // Darker brand green
          700: '#008000',
          800: '#006000',
          900: '#004000',
          950: '#002000',
        },
        // Mapika Brand Colors
        mapika: {
          primary: '#00BF00',    // Brand green
          secondary: '#00A000',  // Darker brand green
          emergency: '#EF4444',  // Red-500
          dark: '#1F2937',       // Gray-800
        }
      },
      animation: {
        'pulse-emergency': 'pulse-emergency 1s cubic-bezier(0.4, 0, 0.6, 1) infinite',
        'pulse-slow': 'pulse-slow 3s ease-in-out infinite',
        'cleaning-progress': 'cleaning-progress 2s ease-in-out infinite',
        'glow-gold': 'glow-gold 2s ease-in-out infinite',
        'bounce-subtle': 'bounce-subtle 2s ease-in-out infinite',
        'slide-up': 'slide-up 0.3s ease-out',
      },
      keyframes: {
        'pulse-emergency': {
          '0%, 100%': {
            opacity: '1',
            transform: 'scale(1)',
          },
          '50%': {
            opacity: '0.5',
            transform: 'scale(1.2)',
          },
        },
        'pulse-slow': {
          '0%, 100%': {
            opacity: '1',
          },
          '50%': {
            opacity: '0.4',
          },
        },
        'cleaning-progress': {
          '0%': {
            width: '20%',
            marginLeft: '0%',
          },
          '50%': {
            width: '50%',
            marginLeft: '25%',
          },
          '100%': {
            width: '20%',
            marginLeft: '80%',
          },
        },
        'glow-gold': {
          '0%, 100%': {
            boxShadow: '0 0 10px 2px rgba(251, 191, 36, 0.4)',
            transform: 'scale(1)',
          },
          '50%': {
            boxShadow: '0 0 25px 8px rgba(251, 191, 36, 0.6)',
            transform: 'scale(1.05)',
          },
        },
        'bounce-subtle': {
          '0%, 100%': {
            transform: 'translateY(0)',
          },
          '50%': {
            transform: 'translateY(-3px)',
          },
        },
        'slide-up': {
          '0%': {
            transform: 'translateY(100%)',
            opacity: '0',
          },
          '100%': {
            transform: 'translateY(0)',
            opacity: '1',
          },
        },
      },
    },
  },
  plugins: [],
}
