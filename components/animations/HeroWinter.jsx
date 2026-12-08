import Image from "next/image";

// Зимний первый экран: ночной пейзаж с ёлкой. Снег рисует <Snowfall /> поверх всего блока.
export default function HeroWinter({ className = "" }) {
  return (
    <div className={`relative mx-auto w-full max-w-[560px] ${className}`}>
      <div className="relative aspect-[4/3] overflow-hidden rounded-[2rem] shadow-lift ring-1 ring-white/20 sm:aspect-[5/4] sm:rounded-[2.5rem]">
        <Image
          src="/winter/hero.jpg"
          alt="Новогодняя ёлка с гирляндами под снегопадом в зимних горах"
          fill
          priority
          sizes="(min-width: 1024px) 560px, 100vw"
          className="object-cover object-[78%_center]"
        />
        <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-[#0a1a2e]/80 to-transparent px-5 pb-4 pt-12 text-white sm:px-7 sm:pb-6">
          <p className="font-display text-xl font-bold sm:text-2xl">С наступающим Новым годом!</p>
          <p className="text-sm text-white/80">Green Garden поздравляет вас и желает свежих и тёплых праздников</p>
        </div>
      </div>
    </div>
  );
}
