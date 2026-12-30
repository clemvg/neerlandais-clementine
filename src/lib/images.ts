import images from "@/content/images.json";

export const CATALOG: Record<string, { nl: string; fr: string }> = images;
export const isCatalogImage = (key: string) => Object.hasOwn(CATALOG, key);
export const mediaIdOf = (image: string) => {
  const m = /^media:(\d+)$/.exec(image);
  return m ? Number(m[1]) : null;
};
