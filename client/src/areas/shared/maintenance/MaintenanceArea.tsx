import { useLocation } from "wouter";
import Maintenance from "./Maintenance";
import type { ReactNode } from "react";
export default function MaintenanceArea({basePath="/employee/service/care",onMenuNavigate,nav}:{basePath?:string;onMenuNavigate?:(id:string)=>void;nav?:ReactNode}){
  const [,setLocation]=useLocation();
  return <Maintenance basePath={basePath} onMenuNavigate={onMenuNavigate} onNavigate={setLocation} nav={nav}/>;
}
