import { ctaClick } from '@simten/shared/analytics';
import { Link } from '@tanstack/react-router';
import { gameUrl } from '@/lib/game-url';

export function CTASection() {
  return (
    <section className="py-16">
      <div className="rounded-2xl border border-gray-200 dark:border-gray-800 bg-gradient-to-b from-gray-100 to-gray-50 dark:from-gray-900 dark:to-gray-950 p-8 md:p-12 text-center">
        <h2 className="text-2xl md:text-3xl font-bold text-gray-900 dark:text-white mb-4">
          Build one yourself
        </h2>
        <p className="text-gray-600 dark:text-gray-400 max-w-xl mx-auto leading-relaxed">
          Every circuit on this page is built from logic gates in Simten. The game starts you with
          one gate and works up, level by level, to a computer of your own.
        </p>
        <div className="mt-8 flex flex-col sm:flex-row items-center justify-center gap-4">
          <a
            href={gameUrl()}
            onClick={ctaClick('game', 'blog_rv32i')}
            className="inline-flex items-center gap-2 px-6 py-3 rounded-lg bg-blue-600 hover:bg-blue-500 text-white font-medium no-underline transition-colors"
          >
            Start building &rarr;
          </a>
          <Link
            to="/cpu/rv32i"
            className="text-sm text-gray-600 dark:text-gray-400 hover:text-gray-900 dark:hover:text-gray-200 transition-colors"
          >
            Or step through this CPU in the debugger
          </Link>
        </div>
      </div>
    </section>
  );
}
