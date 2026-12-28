"use client";

import Link from "next/link";
import MediaImage from "@/components/MediaImage";
import { useCategories } from "@/hooks/use-categories";
import { getCategoryImageUrl } from "@/lib/services";

const GRADIENTS = [
    "from-red-800/80 to-orange-900/80",
    "from-blue-800/80 to-indigo-900/80",
    "from-emerald-800/80 to-teal-900/80",
    "from-purple-800/80 to-violet-900/80",
    "from-amber-700/80 to-orange-800/80",
    "from-cyan-800/80 to-sky-900/80",
    "from-rose-800/80 to-pink-900/80",
    "from-lime-800/80 to-green-900/80",
];
function fallbackGradient(name: string) { return GRADIENTS[name.charCodeAt(0) % GRADIENTS.length]; }

export default function CategoryGrid({ type, showName = true }: { type: string; showName?: boolean }) {
    const categories = useCategories();

    if (!categories.length) return null;

    return (
        <section className="px-4 lg:px-10 space-y-4 py-2">
            <p className="text-[10px] font-black text-muted-foreground/50 uppercase tracking-[0.18em]">Browse by Category</p>
            <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-6 gap-3">
                {categories.map((cat) => {
                    const imgUrl = getCategoryImageUrl(cat);
                    return (
                        <Link
                            key={cat.id}
                            href={`/categories/${cat.slug}`}
                            className="relative overflow-hidden rounded-md border border-border/40 hover:border-primary/50 transition-all hover:scale-105 cursor-pointer aspect-[3/2] group block"
                        >
                            {imgUrl ? (
                                <MediaImage
                                    src={imgUrl}
                                    alt={cat.name}
                                    fill
                                    sizes="(min-width: 768px) 17vw, (min-width: 640px) 33vw, 50vw"
                                    className="object-cover transition-transform duration-500 group-hover:scale-110"
                                />
                            ) : (
                                <div className={`absolute inset-0 bg-gradient-to-br ${fallbackGradient(cat.name)}`} />
                            )}
                            <div className="absolute inset-0 bg-gradient-to-t from-black/85 via-black/20 to-transparent" />
                            {showName && (
                                <span className="absolute bottom-0 left-0 right-0 px-3 pb-2 text-[12px] font-semibold text-white text-left">
                                    {cat.name}
                                </span>
                            )}
                        </Link>
                    );
                })}
            </div>
        </section>
    );
}
