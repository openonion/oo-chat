import { useMemo, type ComponentProps } from 'react'
import { Link, useLocation, useNavigate } from 'react-router'
export { useParams } from 'react-router'

export function usePathname() {
  return useLocation().pathname
}

export function useRouter() {
  const navigate = useNavigate()
  return useMemo(() => ({
    push: (to: string) => navigate(to),
    replace: (to: string) => navigate(to, { replace: true }),
  }), [navigate])
}

export default function AppLink({ href, ...props }: Omit<ComponentProps<typeof Link>, 'to'> & { href: string }) {
  return <Link to={href} {...props} />
}
