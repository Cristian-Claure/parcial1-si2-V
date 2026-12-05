import { useUrlState } from "../../shared/hooks/useUrlState";
import { formatMoney } from "@velora/contracts";
import { useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, Navigate, useNavigate, useParams } from "react-router-dom";
import type { ImageResponse, ProductResponse, VariantResponse } from "@velora/contracts";
import { veloraApi } from "../../core/api/veloraApi";
import { useAuthStore } from "../../core/auth/authStore";
import { useCompanyStore } from "../../core/company/companyStore";
import { useStorefrontBrand } from "../../core/company/useBrand";
import { Notice } from "../../shared/feedback/Notice";
import { primaryImage } from "../../shared/lib/productImages";
import { ProductImagePlaceholder } from "../../shared/ui/ProductImagePlaceholder";
import { PageSkeleton } from "../../shared/ui/Skeleton";
import { ProductReviews, Stars } from "../reviews/ProductReviews";

function price(product: ProductResponse): number { return product.variants.length ? Math.min(...product.variants.map((variant) => variant.price)) : 0; }
function cheapestVariant(product: ProductResponse): VariantResponse | null { return product.variants.length ? product.variants.reduce((min, variant) => variant.price < min.price ? variant : min) : null; }

const COLOR_SWATCHES: Record<string, string> = { Negro: "#1A1613", Marfil: "#F1E7D8", Champagne: "#E4CDA0", Terracota: "var(--terracotta)" };

function displayImagesFor(product: ProductResponse, variantId: string | null): ImageResponse[] {
  const variantImage = product.images.find((image) => image.variantId === variantId);
  if (variantImage) return [variantImage];
  return [...product.images.filter((image) => image.variantId === null)]
    .sort((a, b) => Number(b.primary) - Number(a.primary) || a.sortOrder - b.sortOrder);
}

export function CatalogPage() {
  const companyId = useCompanyStore((state) => state.storefrontCompanyId); const storeBrand = useStorefrontBrand();
  // Filtros y orden en la URL: sobreviven al botón atrás al volver de un producto.
  const { values: filters, set: setFilters } = useUrlState(["q", "categoria", "talla", "color", "orden"] as const);
  const search = filters.q; const category = filters.categoria; const size = filters.talla; const color = filters.color; const sort = filters.orden || "name";
  const setSearch = (value: string) => setFilters({ q: value }); const setCategory = (value: string) => setFilters({ categoria: value }); const setSize = (value: string) => setFilters({ talla: value }); const setColor = (value: string) => setFilters({ color: value }); const setSort = (value: string) => setFilters({ orden: value === "name" ? "" : value });
  const productsQuery = useQuery({ queryKey: ["public-products", companyId], queryFn: () => veloraApi.publicProducts(companyId!), enabled: Boolean(companyId) });
  const categoriesQuery = useQuery({ queryKey: ["public-categories", companyId], queryFn: () => veloraApi.publicCategories(companyId!), enabled: Boolean(companyId) });
  const products = useMemo(() => {
    const term = search.trim().toLowerCase(); const list = [...(productsQuery.data ?? [])].filter((product) =>
      (!term || `${product.name} ${product.brand} ${product.description ?? ""}`.toLowerCase().includes(term)) &&
      (!category || product.categoryId === category) && (!size || product.variants.some((variant) => variant.size === size)) &&
      (!color || product.variants.some((variant) => variant.color === color)));
    list.sort((a, b) => sort === "price-asc" ? price(a) - price(b) : sort === "price-desc" ? price(b) - price(a) : a.name.localeCompare(b.name)); return list;
  }, [productsQuery.data, search, category, size, color, sort]);
  const sizes = useMemo(() => [...new Set((productsQuery.data ?? []).flatMap((product) => product.variants.map((variant) => variant.size)))].sort(), [productsQuery.data]);
  const colors = useMemo(() => [...new Set((productsQuery.data ?? []).flatMap((product) => product.variants.map((variant) => variant.color)))].sort(), [productsQuery.data]);
  if (!companyId) return <Navigate to="/tiendas" replace />;
  return <main className="section"><div className="section-heading"><span className="eyebrow">COLECCIÓN</span><h1>Catálogo {storeBrand?.name ?? ""}</h1><p>{productsQuery.data ? `${products.length} de ${productsQuery.data.length} productos` : "Cargando productos…"}</p></div><div className="catalog-layout"><aside className="filters"><label>Buscar<input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Vestido, marca…" /></label><label>Categoría<select value={category} onChange={(event) => setCategory(event.target.value)}><option value="">Todas</option>{categoriesQuery.data?.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}</select></label><label>Talla<div className="filter-chips">{sizes.map((item) => <button key={item} type="button" className={size === item ? "filter-chip active" : "filter-chip"} onClick={() => setSize(size === item ? "" : item)}>{item}</button>)}</div></label><label>Color<div className="filter-swatches">{colors.map((item) => <button key={item} type="button" className={color === item ? "filter-swatch active" : "filter-swatch"} style={{ background: COLOR_SWATCHES[item] ?? "var(--hairline)" }} aria-label={item} title={item} onClick={() => setColor(color === item ? "" : item)} />)}</div></label><label>Orden<select value={sort} onChange={(event) => setSort(event.target.value)}><option value="name">Nombre</option><option value="price-asc">Precio ↑</option><option value="price-desc">Precio ↓</option></select></label></aside><section><div className="catalog-count">{products.length} productos</div><div className="product-grid">{products.map((product) => <ProductCard product={product} key={product.id} />)}</div>{!productsQuery.isLoading && products.length === 0 ? <Notice>No hay productos que coincidan con estos filtros.</Notice> : null}</section></div></main>;
}

function ProductCard({ product }: { product: ProductResponse }) {
  const image = primaryImage(product);
  const user = useAuthStore((state) => state.user);
  const companyId = useCompanyStore((state) => state.storefrontCompanyId);
  const navigate = useNavigate();
  const client = useQueryClient();
  const cheapest = cheapestVariant(product);
  const quickAdd = useMutation({
    mutationFn: (variant: VariantResponse) => veloraApi.addCartItem({ companyId: companyId!, variantId: variant.id, quantity: 1 }),
    onSuccess: () => client.invalidateQueries({ queryKey: ["cart"] }),
  });

  return <Link className="product-card" to={`/catalogo/${product.slug}`}><div className="product-image">{image ? <img src={image} alt={product.name} /> : <ProductImagePlaceholder />}{cheapest ? <button type="button" className="quick-add-button" disabled={quickAdd.isPending} onClick={(event) => { event.preventDefault(); event.stopPropagation(); if (!user) { navigate("/login", { state: { from: `/catalogo/${product.slug}` } }); return; } if (user.role === "CUSTOMER") quickAdd.mutate(cheapest); }}>{quickAdd.isPending ? "Agregando…" : "Agregar rápido"}</button> : null}</div><div><small>{product.categoryName}</small><h3>{product.name}</h3><p>{product.brand}</p>{product.ratingCount ? <span className="product-card-rating"><Stars value={product.ratingAverage ?? null} size="sm" /><span aria-hidden="true">({product.ratingCount})</span></span> : null}<strong>{formatMoney(price(product))}</strong></div></Link>;
}

export function ProductDetailPage() {
  const { slug = "" } = useParams(); const navigate = useNavigate(); const client = useQueryClient(); const companyId = useCompanyStore((state) => state.storefrontCompanyId); const user = useAuthStore((state) => state.user);
  const [selectedVariantId, setSelectedVariantId] = useState(""); const [message, setMessage] = useState<string | null>(null);
  const [activeImageIndex, setActiveImageIndex] = useState(0);
  const products = useQuery({ queryKey: ["public-products", companyId], queryFn: () => veloraApi.publicProducts(companyId!), enabled: Boolean(companyId) });
  const product = products.data?.find((candidate) => candidate.slug === slug) ?? null;
  const favorites = useQuery({ queryKey: ["favorites"], queryFn: veloraApi.favorites, enabled: user?.role === "CUSTOMER" });
  const selected = product?.variants.find((variant) => variant.id === selectedVariantId) ?? product?.variants[0] ?? null;
  const displayImages = useMemo(() => (product ? displayImagesFor(product, selected?.id ?? null) : []), [product, selected?.id]);
  const favorite = Boolean(product && favorites.data?.some((item) => item.productId === product.id));
  const cartMutation = useMutation({ mutationFn: (variant: VariantResponse) => veloraApi.addCartItem({ companyId: companyId!, variantId: variant.id, quantity: 1 }), onSuccess: async () => { setMessage("Producto agregado a su bolsa."); await client.invalidateQueries({ queryKey: ["cart"] }); } });
  const favoriteMutation = useMutation({ mutationFn: async () => { if (!product) return; if (favorite) await veloraApi.removeFavorite(product.id); else await veloraApi.addFavorite(product.id); }, onSuccess: () => client.invalidateQueries({ queryKey: ["favorites"] }) });
  if (!companyId) return <main className="section"><Notice kind="error">Seleccione una compañía desde el catálogo.</Notice></main>;
  if (products.isLoading) return <main className="section"><PageSkeleton cards={2} /></main>;
  if (!product) return <main className="section"><Notice kind="error">Producto no encontrado.</Notice></main>;
  const activeImage = displayImages[activeImageIndex] ?? displayImages[0] ?? null;
  return <main className="section product-detail" key={product.id}><div className="detail-media"><div className="detail-image">{activeImage ? <img src={activeImage.imageUrl} alt={product.name} /> : <ProductImagePlaceholder />}</div>{displayImages.length > 1 ? <div className="detail-thumbnails">{displayImages.map((img, index) => <button key={img.id} type="button" className={index === activeImageIndex ? "detail-thumbnail active" : "detail-thumbnail"} onClick={() => setActiveImageIndex(index)}><img src={img.imageUrl} alt="" /></button>)}</div> : null}</div><div className="detail-copy"><span className="eyebrow">{product.categoryName}</span><h1>{product.name}</h1>{product.ratingCount ? <a className="rating-link" href="#reviews-heading"><Stars value={product.ratingAverage ?? null} size="sm" /> <span>{product.ratingAverage?.toLocaleString("es-BO", { maximumFractionDigits: 1 })} · {product.ratingCount} {product.ratingCount === 1 ? "reseña" : "reseñas"}</span></a> : null}<p>{product.description ?? "Diseño seleccionado para esta colección."}</p><div className="buy-box"><div className="price-line">{selected ? formatMoney(selected.price, selected.currency) : "Sin variantes"}</div><label>Variante<select value={selected?.id ?? ""} onChange={(event) => { setSelectedVariantId(event.target.value); setActiveImageIndex(0); }}>{product.variants.map((variant) => <option key={variant.id} value={variant.id}>{variant.size} · {variant.color} · {formatMoney(variant.price, variant.currency)}</option>)}</select></label>{message ? <Notice kind="success">{message}</Notice> : null}<div className="actions"><button className="button primary" disabled={!selected || cartMutation.isPending} onClick={() => { if (!user) navigate("/login", { state: { from: `/catalogo/${slug}` } }); else if (user.role === "CUSTOMER" && selected) cartMutation.mutate(selected); }}>Agregar a mi bolsa</button><button className="button secondary" disabled={user?.role !== "CUSTOMER" || favoriteMutation.isPending} onClick={() => favoriteMutation.mutate()}>{favorite ? "Quitar de favoritos" : "Guardar favorito"}</button></div></div><dl className="product-meta"><div><dt>Marca</dt><dd>{product.brand}</dd></div><div><dt>Composición</dt><dd>{product.composition ?? "—"}</dd></div><div><dt>Cuidado</dt><dd>{product.careInstructions ?? "—"}</dd></div></dl></div><ProductReviews companyId={companyId} productId={product.id} /></main>;
}
