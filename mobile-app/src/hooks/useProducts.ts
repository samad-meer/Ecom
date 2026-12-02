import { useState, useEffect, useRef } from 'react';
import { Product, Category } from '../types/product';
import { ProductService } from '../services/productService';

export const useProducts = (initialCategoryId?: number) => {
  // Start from what the shop showed last time, so it opens at once; the fresh
  // list replaces it when it arrives.
  const [products, setProducts] = useState<Product[]>(
    () => ProductService.peekProducts(initialCategoryId) ?? [],
  );
  const [categories, setCategories] = useState<Category[]>(
    () => ProductService.peekCategories() ?? [],
  );
  const [selectedCategory, setSelectedCategory] = useState<number | undefined>(initialCategoryId);
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);

  const fetchData = async () => {
    try {
      setLoading(true);
      const [productsData, categoriesData] = await Promise.all([
        ProductService.getAllProducts(selectedCategory),
        ProductService.getCategories()
      ]);
      setProducts(productsData);
      setCategories(categoriesData);
      setError(null);
    } catch (err) {
      const errorMessage = err instanceof Error ? err.message : 'Failed to fetch data';
      setError(errorMessage);
    } finally {
      setLoading(false);
    }
  };

  const fetchProducts = async (categoryId?: number) => {
    const saved = ProductService.peekProducts(categoryId);
    if (saved) setProducts(saved);
    try {
      setLoading(true);
      const data = await ProductService.getAllProducts(categoryId);
      setProducts(data);
      setError(null);
    } catch (err) {
       // Silent error for filtering
       console.error(err);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    fetchData();
  }, []);

  // The first load above already fetched the products for the starting
  // category; fetching them here too doubled the slowest request on launch.
  const firstRun = useRef(true);
  useEffect(() => {
    if (firstRun.current) {
      firstRun.current = false;
      return;
    }
    fetchProducts(selectedCategory);
  }, [selectedCategory]);

  return {
      products,
      categories,
      selectedCategory,
      setSelectedCategory,
      loading,
      error,
      refetch: fetchData
  };
};
