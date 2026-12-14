import React, { createContext, useContext, useState, useEffect, useCallback, useRef, ReactNode } from 'react';
import {
  loadFavorites,
  saveFavorites,
  loadVisited,
  saveVisited,
  migratieGedaan,
  markeerMigratie,
} from '../services/favorites';
import { loadCache } from '../services/cache';
import { slugId } from '../utils/id';

interface FavoritesContextValue {
  favorites: Set<number>;
  isFavorite: (id: number) => boolean;
  toggleFavorite: (id: number) => void;
  favoriteCount: number;
  visited: Set<number>;
  isVisited: (id: number) => boolean;
  toggleVisited: (id: number) => void;
}

const FavoritesContext = createContext<FavoritesContextValue | null>(null);

export function FavoritesProvider({ children }: { children: ReactNode }) {
  const [favorites, setFavorites] = useState<Set<number>>(new Set());
  const [visited, setVisited] = useState<Set<number>>(new Set());
  const geladen = useRef(false);

  // Bij opstarten inladen vanaf schijf.
  useEffect(() => {
    let geannuleerd = false;
    (async () => {
      const [favIds, visIds, alGedaan] = await Promise.all([
        loadFavorites(),
        loadVisited(),
        migratieGedaan(),
      ]);
      if (geannuleerd) return;

      let fav = favIds;
      let vis = visIds;

      // Eenmalig omnummeren: de id's kwamen uit WordPress en komen nu uit de
      // slug. De cache bevat op dit moment nog de oude nummers én de slugs,
      // dus daarmee is de vertaling te maken. Daarna niet meer nodig.
      if (!alGedaan && (favIds.length > 0 || visIds.length > 0)) {
        const cache = await loadCache();
        if (geannuleerd) return;

        if (cache) {
          const vertaal = new Map<number, number>();
          for (const r of cache.restaurants) {
            if (r.id && r.slug) vertaal.set(r.id, slugId(r.slug));
          }
          const om = (ids: number[]) => ids.map(id => vertaal.get(id) ?? id);
          fav = om(favIds);
          vis = om(visIds);
          await Promise.all([saveFavorites(fav), saveVisited(vis)]);
        }
      }
      if (!alGedaan) await markeerMigratie();

      setFavorites(new Set(fav));
      setVisited(new Set(vis));
      geladen.current = true;
    })();
    return () => { geannuleerd = true; };
  }, []);

  // Persist bij elke wijziging (pas nadat de initiële lading binnen is,
  // anders zou een vroege render de opgeslagen lijst met leeg overschrijven).
  useEffect(() => {
    if (!geladen.current) return;
    saveFavorites(Array.from(favorites));
  }, [favorites]);

  useEffect(() => {
    if (!geladen.current) return;
    saveVisited(Array.from(visited));
  }, [visited]);

  const toggleFavorite = useCallback((id: number) => {
    setFavorites(prev => {
      const next = new Set(prev);
      next.has(id) ? next.delete(id) : next.add(id);
      return next;
    });
  }, []);

  const toggleVisited = useCallback((id: number) => {
    setVisited(prev => {
      const next = new Set(prev);
      next.has(id) ? next.delete(id) : next.add(id);
      return next;
    });
  }, []);

  const isFavorite = useCallback((id: number) => favorites.has(id), [favorites]);
  const isVisited = useCallback((id: number) => visited.has(id), [visited]);

  const value: FavoritesContextValue = {
    favorites,
    isFavorite,
    toggleFavorite,
    favoriteCount: favorites.size,
    visited,
    isVisited,
    toggleVisited,
  };

  return (
    <FavoritesContext.Provider value={value}>
      {children}
    </FavoritesContext.Provider>
  );
}

export function useFavorites() {
  const ctx = useContext(FavoritesContext);
  if (!ctx) throw new Error('useFavorites must be used within FavoritesProvider');
  return ctx;
}
