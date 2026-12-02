// Material Symbols icon font is only used inside the dashboard/classroom,
// so it's loaded here instead of the root layout (keeps it off the landing page's
// critical path). React 19 hoists this stylesheet into <head>.
// NOTE: Google Fonts requires `icon_names` to be in strict ASCII alphabetical order.
const DASHBOARD_ICON_NAMES =
  'account_tree,add,arrow_forward,arrow_right,auto_awesome,auto_stories,biotech,bolt,calendar_today,check,check_circle,chevron_left,chevron_right,close,cloud_done,cloud_off,delete,eco,edit,edit_document,edit_note,event,event_busy,event_note,event_upcoming,functions,history,history_edu,home,insights,menu,menu_book,mic,notifications,photo_camera,play_arrow,play_circle,playlist_add_check,psychology_alt,quiz,replay,schedule,school,science,self_care,settings,star,style,sync,timer,tune,verified,wb_twilight'

export default function DashboardLayout({ children }: { children: React.ReactNode }) {
  return (
    <>
      <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="" />
      <link
        rel="stylesheet"
        href={`https://fonts.googleapis.com/css2?family=Material+Symbols+Outlined:opsz,wght,FILL,GRAD@24,400,0..1,0&icon_names=${DASHBOARD_ICON_NAMES}&display=block`}
        precedence="default"
      />
      {children}
    </>
  )
}
