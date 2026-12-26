// Each collection from Plinthio names its icon (backend config/featuredCollections.js).
import { Gift, Ghost, Utensils, Heart, Sun, Popcorn, Award, Sparkles } from '@lucide/vue';

const ICONS = { gift: Gift, ghost: Ghost, utensils: Utensils, heart: Heart, sun: Sun, popcorn: Popcorn, award: Award };

export function featuredIcon(name) {
  return ICONS[name] || Sparkles;
}
