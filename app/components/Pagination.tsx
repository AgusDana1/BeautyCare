"use client";

import { ChevronLeft, ChevronRight } from "lucide-react";

interface PaginationProps {
  currentPage: number;
  totalPages: number;
  totalItems: number;
  itemsPerPage: number;
  onPageChange: (page: number) => void;
}

/**
 * Generates a compact page list with ellipsis for large page counts.
 */
function getPageNumbers(currentPage: number, totalPages: number): (number | "ellipsis")[] {
  if (totalPages <= 5) {
    return Array.from({ length: totalPages }, (_, i) => i + 1);
  }

  const pages: (number | "ellipsis")[] = [1];

  if (currentPage > 3) {
    pages.push("ellipsis");
  }

  const start = Math.max(2, currentPage - 1);
  const end = Math.min(totalPages - 1, currentPage + 1);

  for (let i = start; i <= end; i++) {
    pages.push(i);
  }

  if (currentPage < totalPages - 2) {
    pages.push("ellipsis");
  }

  pages.push(totalPages);
  return pages;
}

export default function Pagination({
  currentPage,
  totalPages,
  totalItems,
  itemsPerPage,
  onPageChange,
}: PaginationProps) {
  if (totalPages <= 1) return null;

  const startItem = (currentPage - 1) * itemsPerPage + 1;
  const endItem = Math.min(currentPage * itemsPerPage, totalItems);
  const pages = getPageNumbers(currentPage, totalPages);

  return (
    <nav
      aria-label="Navigasi halaman katalog"
      className="pt-6 sm:pt-8 border-t border-[#EAE4DA] flex flex-col sm:flex-row items-center justify-between gap-4"
    >
      {/* Item range summary */}
      <p className="text-xs text-[#57564F] font-sans order-2 sm:order-1">
        Menampilkan{" "}
        <span className="font-medium text-[#292925]">
          {startItem}–{endItem}
        </span>{" "}
        dari <span className="font-medium text-[#292925]">{totalItems}</span> produk
      </p>

      {/* Page controls */}
      <div className="flex items-center gap-1.5 order-1 sm:order-2">
        <button
          type="button"
          onClick={() => onPageChange(currentPage - 1)}
          disabled={currentPage === 1}
          aria-label="Halaman sebelumnya"
          className="h-9 px-2.5 sm:px-3 border border-[#EAE4DA] bg-[#FAF8F4] text-[#292925] hover:border-[#292925] disabled:opacity-40 disabled:cursor-not-allowed transition flex items-center gap-1 text-xs font-medium cursor-pointer"
        >
          <ChevronLeft className="w-3.5 h-3.5" />
          <span className="hidden sm:inline">Sebelumnya</span>
        </button>

        <div className="flex items-center gap-1">
          {pages.map((page, index) =>
            page === "ellipsis" ? (
              <span
                key={`ellipsis-${index}`}
                className="w-8 h-9 flex items-center justify-center text-xs text-[#57564F]"
              >
                ...
              </span>
            ) : (
              <button
                key={page}
                type="button"
                onClick={() => onPageChange(page)}
                aria-current={page === currentPage ? "page" : undefined}
                aria-label={`Halaman ${page}`}
                className={`w-9 h-9 text-xs font-medium border transition cursor-pointer ${
                  page === currentPage
                    ? "bg-[#292925] text-[#FAF8F4] border-[#292925]"
                    : "bg-[#FAF8F4] text-[#57564F] border-[#EAE4DA] hover:border-[#292925] hover:text-[#292925]"
                }`}
              >
                {page}
              </button>
            )
          )}
        </div>

        <button
          type="button"
          onClick={() => onPageChange(currentPage + 1)}
          disabled={currentPage === totalPages}
          aria-label="Halaman berikutnya"
          className="h-9 px-2.5 sm:px-3 border border-[#EAE4DA] bg-[#FAF8F4] text-[#292925] hover:border-[#292925] disabled:opacity-40 disabled:cursor-not-allowed transition flex items-center gap-1 text-xs font-medium cursor-pointer"
        >
          <span className="hidden sm:inline">Berikutnya</span>
          <ChevronRight className="w-3.5 h-3.5" />
        </button>
      </div>
    </nav>
  );
}
