import type { Config } from "tailwindcss";
import tailwindcssAnimate from "tailwindcss-animate";

// One green and one red across the app, whatever name a component asks for.
const teal = {
	50: 'hsl(170 50% 96% / <alpha-value>)',
	100: 'hsl(170 50% 90% / <alpha-value>)',
	200: 'hsl(170 50% 80% / <alpha-value>)',
	300: 'hsl(170 50% 66% / <alpha-value>)',
	400: 'hsl(170 60% 48% / <alpha-value>)',
	500: 'hsl(170 90% 32% / <alpha-value>)',
	600: 'hsl(170 90% 26% / <alpha-value>)',
	700: 'hsl(170 90% 22% / <alpha-value>)',
	800: 'hsl(170 85% 18% / <alpha-value>)',
	900: 'hsl(170 80% 13% / <alpha-value>)',
	950: 'hsl(170 75% 8% / <alpha-value>)',
};
const coral = {
	50: 'hsl(354 80% 97% / <alpha-value>)',
	100: 'hsl(354 80% 93% / <alpha-value>)',
	200: 'hsl(354 80% 87% / <alpha-value>)',
	300: 'hsl(354 85% 80% / <alpha-value>)',
	400: 'hsl(354 90% 73% / <alpha-value>)',
	500: 'hsl(354 80% 60% / <alpha-value>)',
	600: 'hsl(354 72% 48% / <alpha-value>)',
	700: 'hsl(354 72% 40% / <alpha-value>)',
	800: 'hsl(354 70% 32% / <alpha-value>)',
	900: 'hsl(354 65% 24% / <alpha-value>)',
	950: 'hsl(354 60% 14% / <alpha-value>)',
};

export default {
	darkMode: ["class"],
	content: [
		"./pages/**/*.{ts,tsx}",
		"./components/**/*.{ts,tsx}",
		"./app/**/*.{ts,tsx}",
		"./src/**/*.{ts,tsx}",
	],
	prefix: "",
	theme: {
		container: {
			center: true,
			padding: '2rem',
			screens: {
				'2xl': '1400px'
			}
		},
		extend: {
			fontFamily: {
				mono: ['JetBrains Mono', 'ui-monospace', 'SFMono-Regular', 'Menlo', 'monospace'],
			},
			colors: {
				border: 'hsl(var(--border))',
				input: 'hsl(var(--input))',
				ring: 'hsl(var(--ring))',
				background: 'hsl(var(--background))',
				foreground: 'hsl(var(--foreground))',
				primary: {
					DEFAULT: 'hsl(var(--primary))',
					foreground: 'hsl(var(--primary-foreground))'
				},
				secondary: {
					DEFAULT: 'hsl(var(--secondary))',
					foreground: 'hsl(var(--secondary-foreground))'
				},
				destructive: {
					DEFAULT: 'hsl(var(--destructive))',
					foreground: 'hsl(var(--destructive-foreground))'
				},
				muted: {
					DEFAULT: 'hsl(var(--muted))',
					foreground: 'hsl(var(--muted-foreground))'
				},
				accent: {
					DEFAULT: 'hsl(var(--accent))',
					foreground: 'hsl(var(--accent-foreground))'
				},
				popover: {
					DEFAULT: 'hsl(var(--popover))',
					foreground: 'hsl(var(--popover-foreground))'
				},
				card: {
					DEFAULT: 'hsl(var(--card))',
					foreground: 'hsl(var(--card-foreground))'
				},
				sidebar: {
					DEFAULT: 'hsl(var(--sidebar-background))',
					foreground: 'hsl(var(--sidebar-foreground))',
					primary: 'hsl(var(--sidebar-primary))',
					'primary-foreground': 'hsl(var(--sidebar-primary-foreground))',
					accent: 'hsl(var(--sidebar-accent))',
					'accent-foreground': 'hsl(var(--sidebar-accent-foreground))',
					border: 'hsl(var(--sidebar-border))',
					ring: 'hsl(var(--sidebar-ring))'
				},
				success: 'hsl(var(--success))',
				income: 'hsl(var(--income))',
				expense: 'hsl(var(--expense))',
				warning: 'hsl(var(--warning))',
				info: 'hsl(var(--info))',
				emerald: teal,
				green: teal,
				red: coral,
				rose: coral,
				// Net Worth zen page (docs/ideas/prototypes/networth_zen/README.md)
				zen: {
					faint: 'hsl(var(--zen-faint))',
					warm: 'hsl(var(--zen-warm))',
					bar: 'hsl(var(--zen-bar))',
					track: 'hsl(var(--zen-track))',
					'track-strong': 'hsl(var(--zen-track-strong))',
					positive: 'hsl(var(--zen-positive))',
					caution: 'hsl(var(--zen-caution))',
					negative: 'hsl(var(--zen-negative))',
				},
			},
			borderRadius: {
				lg: 'var(--radius)',
				md: 'calc(var(--radius) - 2px)',
				sm: 'calc(var(--radius) - 4px)'
			},
			keyframes: {
				'accordion-down': {
					from: { height: '0' },
					to: { height: 'var(--radix-accordion-content-height)' }
				},
				'accordion-up': {
					from: { height: 'var(--radix-accordion-content-height)' },
					to: { height: '0' }
				},
				'garden-sway': {
					from: { backgroundPosition: '0 0' },
					to: { backgroundPosition: '-1536px 0' }
				},
				// Two-frame pixel scenes on the Journey pyramid. --scene-w is the rendered width of one frame.
				'pyramid-step': {
					from: { backgroundPosition: '0 0' },
					to: { backgroundPosition: 'calc(var(--scene-w) * -2) 0' }
				},
				'goal-drawer-in': {
					from: { opacity: '0', transform: 'translateY(10px)' },
					to: { opacity: '1', transform: 'translateY(0)' }
				}
			},
			animation: {
				'accordion-down': 'accordion-down 0.2s ease-out',
				'accordion-up': 'accordion-up 0.2s ease-out',
				'garden-sway': 'garden-sway 1.8s steps(8) infinite',
				'pyramid-step': 'pyramid-step 1.1s steps(2) infinite',
				'goal-drawer-in': 'goal-drawer-in 300ms cubic-bezier(.16,1,.3,1)'
			}
		}
	},
	plugins: [tailwindcssAnimate],
} satisfies Config;
