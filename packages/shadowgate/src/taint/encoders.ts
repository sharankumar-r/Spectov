/**
 * String Encoders & Variant Generators
 */
export function generateVariants(value: string): string[] {
  if (!value) return [];
  const variants = new Set<string>();
  variants.add(value);
  variants.add(value.toLowerCase());
  variants.add(value.trim());
  return Array.from(variants);
}
