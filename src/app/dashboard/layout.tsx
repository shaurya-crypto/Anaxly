import { DashboardPullToRefresh } from '@/components/dashboard/DashboardPullToRefresh'

// Material Symbols icon font is only used inside the dashboard/classroom,
// so it's loaded here instead of the root layout (keeps it off the landing page's
// critical path). React 19 hoists this stylesheet into <head>.
// NOTE: Google Fonts requires `icon_names` to be in strict ASCII alphabetical order.
const DASHBOARD_ICON_NAMES =
  'account_tree,add,arrow_back,arrow_forward,arrow_right,auto_awesome,auto_stories,biotech,bolt,calendar_month,calendar_today,cast_for_education,check,check_circle,chevron_left,chevron_right,close,cloud_done,cloud_off,co_present,crop_square,delete,deployed_code,description,dock_to_right,done_all,draw,eco,edit,edit_document,edit_note,event,event_available,event_busy,event_note,event_upcoming,expand_more,functions,history,history_edu,home,horizontal_rule,ink_eraser,ink_highlighter,insights,lock,lock_open,menu,menu_book,mic,notifications,open_in_new,payments,photo_camera,play_arrow,play_circle,playlist_add_check,print,progress_activity,psychology_alt,quiz,radio_button_unchecked,record_voice_over,refresh,replay,restart_alt,schedule,school,science,self_care,settings,star,stop,style,sync,timer,toll,trophy,tune,verified,view_in_ar,visibility,visibility_off,wb_twilight,widgets'

export default function DashboardLayout({ children }: { children: React.ReactNode }) {
  return (
    <>
      <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="" />
      <link
        rel="stylesheet"
        href={`https://fonts.googleapis.com/css2?family=Material+Symbols+Outlined:opsz,wght,FILL,GRAD@24,400,0..1,0&icon_names=${DASHBOARD_ICON_NAMES}&display=swap`}
        precedence="default"
      />
      <DashboardPullToRefresh />
      {children}
    </>
  )
}
