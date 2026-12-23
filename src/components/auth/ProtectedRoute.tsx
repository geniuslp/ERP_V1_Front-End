import React, { useRef } from 'react'
import { Navigate, useLocation } from 'react-router-dom'
import { useAppSelector } from '@/store'
import { rememberReturnTo } from '@/services/api'

interface ProtectedRouteProps {
  children: React.ReactNode
}

const ProtectedRoute: React.FC<ProtectedRouteProps> = ({ children }) => {
  const { isAuthenticated } = useAppSelector((state) => state.auth)
  const location = useLocation()
  // Only when the app was opened while logged out; pressing "log out" must not bring the next login back here.
  const openedLoggedIn = useRef(isAuthenticated)
  if (!isAuthenticated) {
    if (!openedLoggedIn.current) rememberReturnTo(location.pathname + location.search)
    return <Navigate to="/login" replace />
  }
  return <>{children}</>
}

export default ProtectedRoute
