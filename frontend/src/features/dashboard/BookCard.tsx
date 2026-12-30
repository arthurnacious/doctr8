/** The dashboard's one teal-adjacent call to action: book a walk-in or scheduled visit. */
import { useState } from 'react'

import { Button } from '#/components/ui/Button'
import { BookingDialog } from '../booking/diary/BookingDialog'

export function BookCard() {
  const [open, setOpen] = useState(false)

  return (
    <div className="relative overflow-hidden rounded-[28px] bg-mint p-6">
      <svg
        aria-hidden="true"
        viewBox="0 0 230 170"
        className="pointer-events-none absolute -right-6 -top-6 h-40 w-40 opacity-[0.12] dark:opacity-[0.08]"
      >
        <path
          d="M10,0 H66 A85,85 0 0 1 66,170 H10 A10,10 0 0 1 0,160 V10 A10,10 0 0 1 10,0 Z M30,30 V140 H66 A55,55 0 0 0 66,30 Z"
          fill="var(--navy-text)"
          fillRule="evenodd"
        />
      </svg>
      <div className="relative flex flex-col gap-3">
        <h2 className="text-lg font-medium text-navy-text">
          Book a patient for a consultation
        </h2>
        <p className="text-sm text-navy-text/80">
          Schedule a visit or check someone in as a walk-in.
        </p>
        <Button variant="navy" className="w-fit" onClick={() => setOpen(true)}>
          Add appointment
        </Button>
      </div>
      {open && (
        <BookingDialog
          onClose={() => setOpen(false)}
          onBooked={() => setOpen(false)}
        />
      )}
    </div>
  )
}
