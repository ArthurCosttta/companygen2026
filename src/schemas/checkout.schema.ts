export interface CreditPlan {
  id: string;
  slug: string;
  name: string;
  credits: number;
  priceCents: number;
  priceFormatted: string;
  pricePerCredit: string;
  savingsPercent: string | null;
  popular: boolean;
  kiwifyUrl?: string;
  description: string;
}
