import { API_URL } from '../constants/config';
import { Product, Category } from '../types/product';
import { fetchWithDeadline, readThroughCache } from './authService';
import { peekJson } from '../offline/cache';

/**
 * A public read that keeps its last answer on the phone (offline/cache.ts),
 * so the shop still opens with no signal.
 *
 * The shared host sometimes answers a read with a 500 that works a second
 * later, so a 5xx is tried twice more before it counts.
 */
const cachedRead = (url: string): Promise<Response> =>
  readThroughCache(url, async (timeoutMs) => {
    let res = await fetchWithDeadline(url, {}, timeoutMs);
    for (const wait of [600, 1500]) {
      if (res.status < 500) break;
      await new Promise((resolve) => setTimeout(resolve, wait));
      res = await fetchWithDeadline(url, {}, timeoutMs);
    }
    return res;
  });

const productsUrl = (categoryId?: number) =>
  `${API_URL}/products/${categoryId ? `?category=${categoryId}` : ''}`;

// `?active=true` is sent explicitly rather than leaning on the server default:
// the default already hides inactive categories from customers, but a staff
// member browsing the shop while signed in would otherwise be handed the
// hidden ones too. Being explicit makes this deterministic for every caller.
const CATEGORIES_URL = `${API_URL}/categories/?active=true`;

export const ProductService = {
  getAllProducts: async (categoryId?: number): Promise<Product[]> => {
    const response = await cachedRead(productsUrl(categoryId));
    if (!response.ok) {
      throw new Error(`Network response was not ok: ${response.status}`);
    }
    return response.json();
  },

  /** What the shop showed last time, for an instant first paint. */
  peekProducts: (categoryId?: number) => peekJson<Product[]>(productsUrl(categoryId)),
  peekCategories: () => peekJson<Category[]>(CATEGORIES_URL),

  getCategories: async (): Promise<Category[]> => {
    try {
      const response = await cachedRead(CATEGORIES_URL);
      if (!response.ok) {
        throw new Error('Failed to fetch categories');
      }
      return await response.json();
    } catch (error) {
      console.error('Error fetching categories:', error);
      return [];
    }
  },

  getProductById: async (id: number): Promise<Product> => {
    const response = await cachedRead(`${API_URL}/products/${id}/`);
    if (!response.ok) {
      throw new Error('Network response was not ok');
    }
    return response.json();
  },
};
