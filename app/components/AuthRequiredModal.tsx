"use client";

import { useEffect } from "react";
import { X, UserX, LogIn, UserPlus } from "lucide-react";

interface AuthRequiredModalProps {
  isOpen: boolean;
  onClose: () => void;
  onOpenAuth: (mode: "login" | "register") => void;
}

export default function AuthRequiredModal({
  isOpen,
  onClose,
  onOpenAuth,
}: AuthRequiredModalProps) {
  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [isOpen, onClose]);

  useEffect(() => {
    if (isOpen) {
      document.body.style.overflow = "hidden";
    } else {
      document.body.style.overflow = "";
    }
    return () => {
      document.body.style.overflow = "";
    };
  }, [isOpen]);

  if (!isOpen) return null;

  return (
    <div
      className="fixed inset-0 z-[85] bg-[#292925]/70 backdrop-blur-xs flex items-center justify-center p-4 sm:p-6 animate-fade-in cursor-pointer font-sans"
      onClick={onClose}
      aria-modal="true"
      role="dialog"
      aria-labelledby="auth-required-title"
    >
      <div
        className="bg-[#FAF8F4] border border-[#EAE4DA] shadow-2xl max-w-md w-full p-6 sm:p-8 relative cursor-default rounded-sm"
        onClick={(e) => e.stopPropagation()}
      >
        <button
          type="button"
          onClick={onClose}
          className="absolute top-4 right-4 text-[#292925]/50 hover:text-[#292925] p-1 transition cursor-pointer"
          aria-label="Tutup"
        >
          <X className="w-5 h-5" />
        </button>

        <div className="text-center space-y-3">
          <div className="w-12 h-12 rounded-full bg-[#EAE4DA]/70 text-[#292925] mx-auto flex items-center justify-center">
            <UserX className="w-5 h-5 text-[#87947B]" />
          </div>

          <span className="text-[10px] font-semibold tracking-[0.2em] uppercase text-[#87947B] block">
            Akses Pemesanan
          </span>

          <h3
            id="auth-required-title"
            className="font-serif text-xl sm:text-2xl text-[#292925]"
          >
            Anda Belum Memiliki Akun
          </h3>

          <p className="text-xs sm:text-sm text-[#57564F] leading-relaxed max-w-xs mx-auto">
            Untuk melakukan pemesanan produk, silakan daftar akun baru atau masuk ke akun BeautyCare Anda terlebih dahulu.
          </p>
        </div>

        <div className="mt-6 space-y-2.5">
          <button
            type="button"
            onClick={() => {
              onClose();
              onOpenAuth("register");
            }}
            className="w-full py-2.5 px-4 bg-[#292925] hover:bg-[#1A1A18] text-[#FAF8F4] text-xs font-medium tracking-wider uppercase transition flex items-center justify-center gap-2 cursor-pointer"
          >
            <UserPlus className="w-3.5 h-3.5" />
            <span>Daftar Akun Baru</span>
          </button>

          <button
            type="button"
            onClick={() => {
              onClose();
              onOpenAuth("login");
            }}
            className="w-full py-2.5 px-4 bg-white border border-[#292925] text-[#292925] hover:bg-[#F5F1EB] text-xs font-medium tracking-wider uppercase transition flex items-center justify-center gap-2 cursor-pointer"
          >
            <LogIn className="w-3.5 h-3.5" />
            <span>Sudah Punya Akun? Masuk</span>
          </button>
        </div>
      </div>
    </div>
  );
}
