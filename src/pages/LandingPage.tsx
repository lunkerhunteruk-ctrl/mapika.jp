import { LIFF_URLS } from '@/lib/constants';

export function LandingPage() {
  return (
    <div className="min-h-screen bg-gradient-to-br from-blue-500 to-emerald-500">
      {/* Hero Section */}
      <div className="flex flex-col items-center justify-center min-h-screen px-4 text-white">
        {/* Logo */}
        <div className="mb-8">
          <h1 className="text-6xl font-bold tracking-tight">
            Mapika
          </h1>
          <p className="text-xl text-center text-white/80 mt-2">
            マピカ
          </p>
        </div>

        {/* Tagline */}
        <p className="text-2xl text-center mb-12 max-w-md">
          地図をタップ。
          <br />
          清掃案件をゲット。
        </p>

        {/* CTA Buttons */}
        <div className="flex flex-col gap-4 w-full max-w-xs">
          <a
            href={LIFF_URLS.CREW}
            className="block w-full py-4 px-6 bg-white text-blue-600 font-bold text-center rounded-xl shadow-lg hover:shadow-xl transition-shadow"
          >
            清掃員として始める
            <span className="block text-sm font-normal text-gray-500 mt-1">
              Crew App
            </span>
          </a>

          <a
            href={LIFF_URLS.HOST}
            className="block w-full py-4 px-6 bg-white/20 backdrop-blur text-white font-bold text-center rounded-xl border-2 border-white/40 hover:bg-white/30 transition-colors"
          >
            物件ホストとして始める
            <span className="block text-sm font-normal text-white/70 mt-1">
              Host App
            </span>
          </a>
        </div>

        {/* Features */}
        <div className="mt-16 grid grid-cols-3 gap-8 text-center max-w-lg">
          <div>
            <div className="text-4xl mb-2">📍</div>
            <p className="text-sm text-white/80">
              地図で案件を
              <br />
              見つける
            </p>
          </div>
          <div>
            <div className="text-4xl mb-2">⚡</div>
            <p className="text-sm text-white/80">
              ワンタップで
              <br />
              応募完了
            </p>
          </div>
          <div>
            <div className="text-4xl mb-2">💰</div>
            <p className="text-sm text-white/80">
              即日報酬
              <br />
              受け取り
            </p>
          </div>
        </div>
      </div>

      {/* Footer */}
      <footer className="absolute bottom-4 left-0 right-0 text-center text-white/60 text-sm">
        &copy; 2024 Mapika. All rights reserved.
      </footer>
    </div>
  );
}
