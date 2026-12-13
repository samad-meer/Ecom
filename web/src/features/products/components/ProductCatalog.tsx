"use client";

import { useEffect, useRef, useState } from "react";
import { trackSearch } from "@/lib/events";
import { Card } from "@/components/ui";
import { useDebouncedValue } from "@/hooks/useDebouncedValue";
import { useCategories } from "../hooks/useCategories";
import { useProducts } from "../hooks/useProducts";
import { HeroSection } from "./HeroSection";
import { CategoryFilter } from "./CategoryFilter";
import { ProductGrid, ProductGridSkeleton } from "./ProductGrid";

/** Home storefront: hero + category filter + server-filtered product grid. */
export function ProductCatalog() {
  const [search, setSearch] = useState("");
  const [category, setCategory] = useState<number | null>(null);
  const debouncedSearch = useDebouncedValue(search, 350);

  const { data: categories } = useCategories();
  const {
    data: products,
    loading,
    error,
  } = useProducts({ category, search: debouncedSearch });

  // What customers look for, and whether the shop had it: reported once they
  // have stopped typing and the matching products have loaded, once per search.
  const lastSearchSent = useRef("");
  useEffect(() => {
    const query = debouncedSearch.trim();
    if (loading || error || query.length < 2) return;
    if (query.toLowerCase() === lastSearchSent.current) return;
    const timer = setTimeout(() => {
      lastSearchSent.current = query.toLowerCase();
      trackSearch(query, products?.length ?? 0);
    }, 1200);
    return () => clearTimeout(timer);
  }, [debouncedSearch, loading, error, products]);

  return (
    <div className="flex flex-col gap-10">
      <HeroSection search={search} onSearchChange={setSearch} />

      <CategoryFilter
        categories={categories ?? []}
        active={category}
        onChange={setCategory}
      />

      <section>
        {error ? (
          <Card className="border-rose-400/30 p-6 text-center text-rose-200">
            Unable to load products. Please try again later.
          </Card>
        ) : loading ? (
          <ProductGridSkeleton />
        ) : (
          <ProductGrid products={products ?? []} />
        )}
      </section>
    </div>
  );
}
