import { Injectable, inject } from '@angular/core';
import { BehaviorSubject, Observable, finalize, map, take } from 'rxjs';
import { CatalogApiService } from './catalog-api';
import { CategoryCard } from '../../shared/category-card.model';
import { Product } from '../../shared/product.model';

@Injectable({
    providedIn: 'root'
})
export class CatalogStore {
    private readonly catalogApi = inject(CatalogApiService);

    private readonly productsSubject = new BehaviorSubject<Product[]>([]);
    private readonly loadingSubject = new BehaviorSubject<boolean>(false);
    private readonly errorSubject = new BehaviorSubject<string | null>(null);
    private hasLoaded = false;

    readonly products$: Observable<Product[]> = this.productsSubject.asObservable();
    readonly loading$: Observable<boolean> = this.loadingSubject.asObservable();
    readonly error$: Observable<string | null> = this.errorSubject.asObservable();

    readonly categoryCards$: Observable<CategoryCard[]> = this.products$.pipe(
        map((products) => this.buildCategoryCards(products))
    );

    loadProducts(forceRefresh = false): void {
        if (this.hasLoaded && !forceRefresh) {
            return;
        }

        this.loadingSubject.next(true);
        this.errorSubject.next(null);

        this.catalogApi
            .getProducts()
            .pipe(
                take(1),
                finalize(() => this.loadingSubject.next(false))
            )
            .subscribe({
                next: (products) => {
                    const validProducts = (products ?? [])
                        .filter((item) => this.isValidProduct(item) && item.available !== false)
                        .map((item) => ({
                            ...item,
                            name: this.toSentenceCase(item.name),
                            category: this.toSentenceCase(item.category),
                            imageUrl: this.normalizeImageUrl(item.imageUrl, item.category)
                        }));
                    this.productsSubject.next(validProducts);
                    this.hasLoaded = true;
                },
                error: () => {
                    this.errorSubject.next('No se pudieron cargar los productos del catálogo.');
                }
            });
    }

    getProductsByCategorySlug(slug: string): Observable<Product[]> {
        const normalizedSlug = this.toSlug(slug);

        return this.products$.pipe(
            map((products) =>
                products.filter(
                    (product) =>
                        this.toSlug(product.category) === normalizedSlug ||
                        this.toSlug(product.size ?? '') === normalizedSlug
                )
            )
        );
    }

    getCategoryNameBySlug(slug: string): Observable<string> {
        const normalizedSlug = this.toSlug(slug);

        return this.categoryCards$.pipe(
            map((cards) => {
                const found = cards.find((card) => card.slug === normalizedSlug);
                return found ? found.name : this.toSentenceCase(slug.replace(/-/g, ' '));
            })
        );
    }

    toSlug(value: string): string {
        return (value ?? '')
            .trim()
            .toLowerCase()
            .normalize('NFD')
            .replace(/[\u0300-\u036f]/g, '')
            .replace(/[^a-z0-9]+/g, '-')
            .replace(/^-+|-+$/g, '');
    }

    private toSentenceCase(value: string): string {
        const clean = (value ?? '').trim().replace(/\s+/g, ' ');
        if (!clean) {
            return '';
        }

        const lower = clean.toLocaleLowerCase('es');
        return lower.charAt(0).toLocaleUpperCase('es') + lower.slice(1);
    }

    private normalizeImageUrl(rawUrl: string, category?: string): string {
        const cleanUrl = (rawUrl ?? '').trim();
        if (!cleanUrl) {
            return '';
        }

        if (/^https?:\/\//i.test(cleanUrl)) {
            const driveMatch = cleanUrl.match(
                /drive\.google\.com\/(?:file\/d\/|open\?id=|uc\?(?:export=view&)?id=)([a-zA-Z0-9_-]+)/
            );

            if (driveMatch?.[1]) {
                return `https://lh3.googleusercontent.com/d/${driveMatch[1]}=w1000`;
            }

            return cleanUrl;
        }

        if (cleanUrl.startsWith('assets/') || cleanUrl.startsWith('/')) {
            return cleanUrl;
        }

        const cleanFileName = cleanUrl.replace(/^\/+/, '');
        const hasExtension = /\.[a-z0-9]{2,5}$/i.test(cleanFileName);
        const fileName = hasExtension ? cleanFileName : `${cleanFileName}.jpg`;
        const categoryFolder = this.toSlug(category ?? '');

        return categoryFolder
            ? `assets/images/catalog/${categoryFolder}/${fileName}`
            : `assets/images/catalog/${fileName}`;
    }

    private isValidProduct(product: Product | null | undefined): product is Product {
        if (!product) {
            return false;
        }

        const hasValidStrings =
            typeof product.name === 'string' && product.name.trim().length > 0 &&
            typeof product.category === 'string' && product.category.trim().length > 0 &&
            typeof product.imageUrl === 'string' && product.imageUrl.trim().length > 0;

        const hasValidSize =
            product.size === undefined ||
            product.size === null ||
            typeof product.size === 'string';

        const numericPrice = Number(product.price);
        const hasValidPrice = Number.isFinite(numericPrice) && numericPrice > 0;

        return hasValidStrings && hasValidSize && hasValidPrice;
    }

    private buildCategoryCards(products: Product[]): CategoryCard[] {
        const categoriesMap = new Map<string, CategoryCard>();

        for (const product of products) {
            const image = product.imageUrl.trim();
            const candidateNames = [product.category?.trim(), product.size?.trim()].filter(
                (name): name is string => Boolean(name)
            );

            for (const rawName of candidateNames) {
                const cleanName = this.toSentenceCase(rawName);
                const slug = this.toSlug(cleanName);
                if (!slug) {
                    continue;
                }

                const existing = categoriesMap.get(slug);
                if (!existing) {
                    categoriesMap.set(slug, {
                        name: cleanName,
                        slug,
                        coverImage: image
                    });
                } else if (!existing.coverImage && image) {
                    existing.coverImage = image;
                }
            }
        }

        return Array.from(categoriesMap.values());
    }
}