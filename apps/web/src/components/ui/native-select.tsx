import * as React from "react"
import { cn } from "cn"

/**
 * A lista de opções do próprio aparelho, com a altura, a letra e a seta dos outros campos. A seta
 * vem de `styles.css`: cada navegador desenhava a sua, por cima do fim do texto.
 */
function NativeSelect({ className, ...props }: React.ComponentProps<"select">) {
  return (
    <select
      data-slot="native-select"
      className={cn(
        "h-10 max-w-full min-w-0 rounded-lg border border-input bg-background pr-8 pl-2.5 text-sm font-normal text-foreground transition-colors outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 disabled:cursor-not-allowed disabled:opacity-50 aria-invalid:border-destructive dark:bg-input/30",
        className
      )}
      {...props}
    />
  )
}

export { NativeSelect }
