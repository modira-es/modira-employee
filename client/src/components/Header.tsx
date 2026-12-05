import { Button } from "@/components/ui/button";
import {
  Menu,
  X,
  Zap,
  ChevronDown,
  ChevronUp,
  BookOpen,
  LogIn,
} from "lucide-react";
import { useState, useEffect } from "react";

export default function Header() {
  const [isOpen, setIsOpen] = useState(false);
  const [isScrolled, setIsScrolled] = useState(false);
  const [isClientMenuOpen, setIsClientMenuOpen] = useState(false);

  useEffect(() => {
    const handleScroll = () => {
      setIsScrolled(window.scrollY > 10);
    };

    window.addEventListener("scroll", handleScroll, { passive: true });

    return () => window.removeEventListener("scroll", handleScroll);
  }, []);

  const scrollToSection = (id: string) => {
    const element = document.getElementById(id);

    if (element) {
      element.scrollIntoView({ behavior: "smooth" });
      setIsOpen(false);
      setIsClientMenuOpen(false);
    }
  };

  return (
    <header
      className={`
        fixed
        top-0
        left-0
        w-full
        h-[80px]
        z-50
        transition-all
        duration-300

        ${
          isScrolled
            ? "bg-surface/95 backdrop-blur-md shadow-sm border-b border-brand/10"
            : "bg-transparent border-b border-transparent"
        }
      `}
    >
      <nav
        className="
          container
          mx-auto
          h-[80px]
          pl-10
          pr-4
          flex
          items-center
          justify-between
        "
      >

        {/* =====================================================
            LOGO
            ===================================================== */}

        <div className="flex items-center gap-3 h-full">

          {(
            isScrolled
              ? import.meta.env.VITE_APP_LOGO_DARK
              : import.meta.env.VITE_APP_LOGO
          ) &&
          !(
            isScrolled
              ? import.meta.env.VITE_APP_LOGO_DARK
              : import.meta.env.VITE_APP_LOGO
          ).startsWith("%") ? (
            <img
              src={
                isScrolled
                  ? import.meta.env.VITE_APP_LOGO_DARK
                  : import.meta.env.VITE_APP_LOGO
              }
              alt="Logo"
              className="
                h-8
                w-auto
                object-contain
              "
              onError={(e) => {
                (e.target as HTMLImageElement).style.display = "none";

                const parent =
                  (e.target as HTMLElement).parentElement;

                if (parent) {
                  const fallback = document.createElement("div");

                  fallback.className = isScrolled
                    ? "bg-brand-hover/10 p-1.5 rounded-lg"
                    : "bg-white/20 p-1.5 rounded-lg";

                  fallback.innerHTML = `
                    <svg
                      class="h-5 w-5 ${
                        isScrolled
                          ? "text-brand-ink"
                          : "text-white"
                      }"
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="currentColor"
                      stroke-width="2"
                      stroke-linecap="round"
                      stroke-linejoin="round"
                    >
                      <path d="M13 2L3 14h9l-1 8 10-12h-9l1-8z"/>
                    </svg>
                  `;

                  parent.prepend(fallback);
                }
              }}
            />
          ) : (
            <div
              className={`
                p-1.5
                rounded-lg
                transition-all
                duration-300

                ${
                  isScrolled
                    ? "bg-brand-hover/10"
                    : "bg-white/20"
                }
              `}
            >
              <Zap
                className={`
                  h-5
                  w-5
                  transition-colors
                  duration-300

                  ${
                    isScrolled
                      ? "text-brand-ink"
                      : "text-white"
                  }
                `}
              />
            </div>
          )}

          {/* Nombre de la marca */}

          <span
            className={`
              modira-font
              text-xl
              leading-none
              flex
              items-center
              translate-y-[2px]
              transition-colors
              duration-300

              ${
                isScrolled
                  ? "text-brand-ink"
                  : "text-white"
              }
            `}
          >
            MODIRA
          </span>

        </div>


        {/* =====================================================
            DESKTOP NAVIGATION
            ===================================================== */}

        <div className="hidden md:flex items-center gap-8">

          {/* Quiénes somos */}

          <a
            href="/quienes-somos"
            onClick={() => {
              setIsOpen(false);
              setIsClientMenuOpen(false);
            }}
            className={`
              text-[14px]
              font-medium
              transition-colors
              duration-300

              ${
                isScrolled
                  ? "text-brand-ink/80 hover:text-brand-ink"
                  : "text-white/80 hover:text-white"
              }
            `}
          >
            Quiénes somos
          </a>


          {/* Cómo trabajamos */}

          <a
            href="/como-trabajamos"
            onClick={() => {
              setIsOpen(false);
              setIsClientMenuOpen(false);
            }}
            className={`
              text-[14px]
              font-medium
              transition-colors
              duration-300

              ${
                isScrolled
                  ? "text-brand-ink/80 hover:text-brand-ink"
                  : "text-white/80 hover:text-white"
              }
            `}
          >
            Cómo trabajamos
          </a>


          {/* Servicios */}

          <a
            href="/servicios"
            onClick={() => {
              setIsOpen(false);
              setIsClientMenuOpen(false);
            }}
            className={`
              text-[14px]
              font-medium
              transition-colors
              duration-300

              ${
                isScrolled
                  ? "text-brand-ink/80 hover:text-brand-ink"
                  : "text-white/80 hover:text-white"
              }
            `}
          >
            Servicios
          </a>


          {/* FAQ */}

          <button
            onClick={() => scrollToSection("faq")}
            className={`
              text-[14px]
              font-medium
              transition-colors
              duration-300

              ${
                isScrolled
                  ? "text-brand-ink/80 hover:text-brand-ink"
                  : "text-white/80 hover:text-white"
              }
            `}
          >
            FAQ
          </button>


          {/* =================================================
              ÁREA DE CLIENTES — DESPLEGABLE
              ================================================= */}

          <div className="relative">

            <button
              type="button"
              onClick={() =>
                setIsClientMenuOpen(!isClientMenuOpen)
              }
              className={`
                flex
                items-center
                gap-1.5
                text-[14px]
                font-medium
                transition-colors
                duration-300

                ${
                  isScrolled
                    ? "text-brand-ink/80 hover:text-brand-ink"
                    : "text-white/80 hover:text-white"
                }
              `}
            >
              Área de Clientes

              {isClientMenuOpen ? (
                <ChevronUp className="h-4 w-4" />
              ) : (
                <ChevronDown className="h-4 w-4" />
              )}
            </button>


            {/* Desplegable */}

            {isClientMenuOpen && (
              <div
                className={`
                  absolute
                  right-0
                  top-[calc(100%+14px)]
                  w-[230px]
                  overflow-hidden
                  rounded-xl
                  border
                  shadow-xl

                  ${
                    isScrolled
                      ? "border-line-subtle bg-surface"
                      : "border-white/10 bg-brand-hover"
                  }
                `}
              >

                {/* Guía de usuario */}

                <a
                  href="/guia-usuario"
                  onClick={() => {
                    setIsClientMenuOpen(false);
                    setIsOpen(false);
                  }}
                  className={`
                    flex
                    items-center
                    gap-3
                    px-4
                    py-3.5
                    text-sm
                    font-medium
                    transition-colors

                    ${
                      isScrolled
                        ? "text-brand-ink hover:bg-surface-3"
                        : "text-white hover:bg-white/10"
                    }
                  `}
                >
                  <BookOpen className="h-4 w-4 flex-shrink-0" />

                  <span>
                    Guía de usuario
                  </span>
                </a>


                {/* Acceso al Área de Cliente */}

                <a
                  href="/area-cliente"
                  onClick={() => {
                    setIsClientMenuOpen(false);
                    setIsOpen(false);
                  }}
                  className={`
                    flex
                    items-center
                    gap-3
                    border-t
                    px-4
                    py-3.5
                    text-sm
                    font-medium
                    transition-colors

                    ${
                      isScrolled
                        ? "border-line-subtle text-brand-ink hover:bg-surface-3"
                        : "border-white/10 text-white hover:bg-white/10"
                    }
                  `}
                >
                  <LogIn className="h-4 w-4 flex-shrink-0" />

                  <span>
                    Acceder al Área de Cliente
                  </span>
                </a>

              </div>
            )}

          </div>


          {/* =================================================
              AUDITORÍA
              ================================================= */}

          <Button
            onClick={() => scrollToSection("auditoria")}
            className={`
              text-[14px]
              font-bold
              px-5
              py-2.5
              rounded-lg
              transition-all
              duration-300
              shadow-sm
              hover:shadow-md

              ${
                isScrolled
                  ? "bg-brand-hover text-white hover:bg-brand-hover"
                  : "bg-surface text-brand-ink hover:bg-surface-3"
              }
            `}
          >
            Auditoría Gratuita
          </Button>

        </div>


        {/* =====================================================
            MOBILE MENU BUTTON
            ===================================================== */}

        <button
          className={`
            md:hidden
            p-2
            rounded-lg
            transition-colors
            duration-300

            ${
              isScrolled
                ? "text-brand-ink"
                : "text-white"
            }
          `}
          onClick={() => setIsOpen(!isOpen)}
          aria-label="Toggle menu"
        >
          {isOpen ? (
            <X size={24} />
          ) : (
            <Menu size={24} />
          )}
        </button>

      </nav>


      {/* =====================================================
          MOBILE NAVIGATION
          ===================================================== */}

      {isOpen && (
        <div
          className={`
            md:hidden
            border-b
            px-4
            py-4
            space-y-3
            animate-in
            fade-in
            slide-in-from-top-2
            transition-colors
            duration-300

            ${
              isScrolled
                ? "bg-surface border-brand/10"
                : "bg-navy/95 border-white/10 backdrop-blur-md"
            }
          `}
        >

          {/* Servicios */}

          <a
            href="/servicios"
            onClick={() => setIsOpen(false)}
            className={`
              block
              w-full
              text-left
              py-2
              text-[15px]
              font-medium
              transition-colors

              ${
                isScrolled
                  ? "text-brand-ink/80 hover:text-brand-ink"
                  : "text-white/80 hover:text-white"
              }
            `}
          >
            Servicios
          </a>


          {/* Cómo trabajamos */}

          <a
            href="/como-trabajamos"
            onClick={() => setIsOpen(false)}
            className={`
              block
              w-full
              text-left
              py-2
              text-[15px]
              font-medium
              transition-colors

              ${
                isScrolled
                  ? "text-brand-ink/80 hover:text-brand-ink"
                  : "text-white/80 hover:text-white"
              }
            `}
          >
            Cómo trabajamos
          </a>


          {/* FAQ */}

          <button
            onClick={() => scrollToSection("faq")}
            className={`
              block
              w-full
              text-left
              py-2
              text-[15px]
              font-medium
              transition-colors

              ${
                isScrolled
                  ? "text-brand-ink/80 hover:text-brand-ink"
                  : "text-white/80 hover:text-white"
              }
            `}
          >
            FAQ
          </button>


          {/* =================================================
              ÁREA DE CLIENTES — MÓVIL
              ================================================= */}

          <div>

            <button
              type="button"
              onClick={() =>
                setIsClientMenuOpen(!isClientMenuOpen)
              }
              className={`
                flex
                w-full
                items-center
                justify-between
                py-2
                text-[15px]
                font-medium
                transition-colors

                ${
                  isScrolled
                    ? "text-brand-ink/80 hover:text-brand-ink"
                    : "text-white/80 hover:text-white"
                }
              `}
            >

              <span>
                Área de Clientes
              </span>

              {isClientMenuOpen ? (
                <ChevronUp className="h-4 w-4" />
              ) : (
                <ChevronDown className="h-4 w-4" />
              )}

            </button>


            {isClientMenuOpen && (
              <div
                className={`
                  mt-1
                  ml-2
                  space-y-1
                  border-l
                  pl-3

                  ${
                    isScrolled
                      ? "border-brand/15"
                      : "border-white/20"
                  }
                `}
              >

                {/* Guía de usuario */}

                <a
                  href="/guia-usuario"
                  onClick={() => {
                    setIsClientMenuOpen(false);
                    setIsOpen(false);
                  }}
                  className={`
                    flex
                    items-center
                    gap-3
                    py-2
                    text-[14px]
                    transition-colors

                    ${
                      isScrolled
                        ? "text-brand-ink/70 hover:text-brand-ink"
                        : "text-white/70 hover:text-white"
                    }
                  `}
                >
                  <BookOpen className="h-4 w-4" />

                  Guía de usuario
                </a>


                {/* Acceso */}

                <a
                  href="/area-cliente"
                  onClick={() => {
                    setIsClientMenuOpen(false);
                    setIsOpen(false);
                  }}
                  className={`
                    flex
                    items-center
                    gap-3
                    py-2
                    text-[14px]
                    transition-colors

                    ${
                      isScrolled
                        ? "text-brand-ink/70 hover:text-brand-ink"
                        : "text-white/70 hover:text-white"
                    }
                  `}
                >
                  <LogIn className="h-4 w-4" />

                  Acceder al Área de Cliente
                </a>

              </div>
            )}

          </div>


          {/* =================================================
              AUDITORÍA — MÓVIL
              ================================================= */}

          <Button
            onClick={() => scrollToSection("auditoria")}
            className={`
              w-full
              text-[15px]
              font-medium
              transition-all
              duration-300

              ${
                isScrolled
                  ? "bg-brand-hover text-white hover:bg-brand-hover"
                  : "bg-surface text-brand-ink hover:bg-surface-3"
              }
            `}
          >
            Auditoría Gratuita
          </Button>

        </div>
      )}

    </header>
  );
}