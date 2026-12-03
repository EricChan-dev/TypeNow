import { HomeLoadingCat } from "@/components/home/HomeLoadingCat"

/**
 * /home/* 路由级加载占位：与 HomeClientA 共用同一组件，避免加载中途切回转圈。
 */
export default function HomeLoading() {
  return <HomeLoadingCat />
}
