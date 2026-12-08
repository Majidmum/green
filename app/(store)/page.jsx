import { createClient } from "@/lib/supabase/server";
import { getHomeData } from "@/lib/data/catalog";
import { firstOrderPercent, getFirstOrderInfo } from "@/lib/data/first-order";
import {
  BannerStrip, Benefits, CategoryGrid, ContactsBlock, Hero,
  HowItWorks, PromotionsStrip, ReviewsSection, SeasonBanner, ServicesGrid, StatsBand,
} from "@/components/store/HomeSections";

export default async function HomePage() {
  const supabase = createClient();
  const [data, firstInfo] = await Promise.all([getHomeData(supabase), getFirstOrderInfo(supabase)]);

  return (
    <>
      <Hero firstOrderPercent={firstOrderPercent(firstInfo)} />
      <BannerStrip banners={data.banners} />
      <ServicesGrid services={data.services} />
      <CategoryGrid categories={data.categories} />
      <HowItWorks />
      <StatsBand stats={data.stats} />
      <PromotionsStrip promotions={data.promotions} />
      <SeasonBanner products={data.seasonal} />
      <Benefits />
      <ReviewsSection reviews={data.reviews} />
      <ContactsBlock info={data.info} />
    </>
  );
}
