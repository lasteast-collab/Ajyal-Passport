/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  // Button variants are composed as `btn-${variant}` in components/ui.tsx
  safelist: ['btn-primary', 'btn-turq', 'btn-gold', 'btn-ghost', 'btn-outline', 'btn-danger', 'btn-sm'],
  theme: {
    extend: {
      colors: {
        navy: { 50: '#eef2fb', 100: '#d6def3', 200: '#adbde6', 300: '#7b93d1', 400: '#4d69b8', 500: '#2f4b9a', 600: '#213a7d', 700: '#182c63', 800: '#10204a', 900: '#0a1636', 950: '#060e24' },
        turq: { 50: '#ecfdfa', 100: '#cffaf1', 200: '#a0f2e3', 300: '#62e3d1', 400: '#2ccbb9', 500: '#14b0a0', 600: '#0d8d82', 700: '#0f7069', 800: '#115955', 900: '#124a47' },
        gold: { 50: '#fdf9ec', 100: '#f9efc9', 200: '#f2dd8f', 300: '#e9c655', 400: '#dcae2f', 500: '#c6951e', 600: '#a97417', 700: '#875516', 800: '#704419', 900: '#5f3a19' },
      },
      fontFamily: {
        sans: ['Rubik', 'system-ui', 'sans-serif'],
        display: ['Cinzel', 'Rubik', 'serif'],
      },
      boxShadow: { passport: '0 25px 50px -12px rgba(6,14,36,.55), inset 0 0 0 1px rgba(220,174,47,.25)' },
    },
  },
  plugins: [],
};
