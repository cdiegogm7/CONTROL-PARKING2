/** @type {import('tailwindcss').Config} */
module.exports = {
  // Tailwind busca aquí las clases que usas. Si separas el JS en módulos, ya queda cubierto.
  content: ["./index.html", "./*.js", "./js/**/*.js"],
  theme: {
    extend: {
      fontFamily: {
        sans: ['Inter', 'system-ui', 'sans-serif'],
      },
      colors: {
        brand: {
          50: '#eff6ff',
          100: '#dbeafe',
          500: '#3b82f6',
          600: '#2563eb',
          700: '#1d4ed8',
          800: '#1e40af',
          900: '#0f172a',
        },
      },
    },
  },
  plugins: [],
};
