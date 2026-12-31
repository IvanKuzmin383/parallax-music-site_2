"use client"

import type { ComponentProps } from "react"
import { Checkbox } from "@/components/ui/checkbox"
import { FormControl, FormItem, FormLabel, FormMessage } from "@/components/ui/form"

type ContactConsentProps = Pick<ComponentProps<typeof Checkbox>, "checked" | "onCheckedChange" | "disabled">

export function ContactConsent(props: ContactConsentProps) {
  return (
    <FormItem className="flex items-start gap-3">
      <FormControl>
        <Checkbox className="mt-0.5" {...props} />
      </FormControl>
      <div className="min-w-0 flex-1 space-y-1 text-left text-sm text-muted-foreground [overflow-wrap:anywhere]">
        <FormLabel className="block font-normal leading-5">
          Я даю согласие на обработку моих персональных данных в соответствии с{" "}
          <a
            href="/privacy"
            target="_blank"
            rel="noopener noreferrer"
            className="underline hover:no-underline"
          >
            Политикой конфиденциальности
          </a>{" "}
          и{" "}
          <a
            href="/terms"
            target="_blank"
            rel="noopener noreferrer"
            className="underline hover:no-underline"
          >
            Условиями использования сайта
          </a>
          .
        </FormLabel>
        <FormMessage />
      </div>
    </FormItem>
  )
}
