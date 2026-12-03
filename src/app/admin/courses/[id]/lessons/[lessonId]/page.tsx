"use client"

import { useEffect, useState, useCallback, useRef, useMemo } from "react"
import { useParams, useRouter } from "next/navigation"
import {
  Row,
  Col,
  Card,
  Typography,
  Button,
  Input,
  Space,
  Popconfirm,
  App,
  Spin,
  Drawer,
  Tag,
  Divider,
  Empty,
  Modal,
  Tabs,
  Upload,
} from "antd"
import type { UploadFile } from "antd"
import {
  InboxOutlined,
  ArrowLeftOutlined,
  PlusOutlined,
  DeleteOutlined,
  SaveOutlined,
  ScissorOutlined,
  BulbOutlined,
  HolderOutlined,
} from "@ant-design/icons"
import {
  DndContext,
  closestCenter,
  PointerSensor,
  useSensor,
  useSensors,
  type DragEndEvent,
} from "@dnd-kit/core"
import {
  SortableContext,
  verticalListSortingStrategy,
  useSortable,
  arrayMove,
} from "@dnd-kit/sortable"
import { CSS } from "@dnd-kit/utilities"
import { useAdminMobile } from "@/lib/hooks/useAdminMobile"

const { Title, Text } = Typography

interface Chunk {
  order: number
  text: string
  chinese: string
}

interface Sentence {
  id: string
  english: string
  chinese: string
  sortOrder: number
  chunks: Chunk[] | null
}

/** 接口单页上限（服务端 MAX_PAGE_SIZE=100），超过会被静默钳到 100。 */
const SENTENCE_PAGE_SIZE = 100
/** 兜底：最多取 40 页（4000 句）。线上最大的一课 960 句，正常远到不了。 */
const MAX_SENTENCE_PAGES = 40

async function fetchAllSentences(
  lessonId: string,
): Promise<{ rows: Sentence[]; total: number }> {
  const rows: Sentence[] = []
  let total = Number.POSITIVE_INFINITY

  for (let current = 1; current <= MAX_SENTENCE_PAGES; current++) {
    const res = await fetch(
      `/api/admin/sentences?lessonId=${encodeURIComponent(lessonId)}` +
        `&pageSize=${SENTENCE_PAGE_SIZE}&current=${current}`,
    )
    if (!res.ok) throw new Error(`HTTP ${res.status}`)
    const json = (await res.json()) as { data?: Sentence[]; total?: number }
    const page = json.data ?? []
    rows.push(...page)
    total = Number(json.total ?? rows.length)
    if (page.length === 0 || rows.length >= total) break
  }

  rows.sort((a, b) => a.sortOrder - b.sortOrder)
  return { rows, total: Number.isFinite(total) ? total : rows.length }
}

function SortableItem({
  id,
  children,
}: {
  id: string
  children: (props: { dragHandle: React.ReactNode }) => React.ReactNode
}) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({
    id,
  })
  const style = {
    transform: CSS.Transform.toString(transform),
    transition,
    opacity: isDragging ? 0.5 : 1,
  }
  return (
    <div ref={setNodeRef} style={style}>
      {children({
        dragHandle: (
          <span
            {...attributes}
            {...listeners}
            style={{ cursor: "grab", color: "#999", padding: "0 8px" }}
          >
            <HolderOutlined />
          </span>
        ),
      })}
    </div>
  )
}

export default function LessonDetailPage() {
  const { message, modal } = App.useApp()
  const isMobile = useAdminMobile()
  const { id: courseId, lessonId } = useParams<{ id: string; lessonId: string }>()
  const router = useRouter()

  const [sentences, setSentences] = useState<Sentence[]>([])
  const [reorderDisabled, setReorderDisabled] = useState(false)
  const [lessonTitle, setLessonTitle] = useState("")
  const [loading, setLoading] = useState(true)
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [editEnglish, setEditEnglish] = useState("")
  const [editChinese, setEditChinese] = useState("")
  const [chunks, setChunks] = useState<Chunk[]>([])
  const [savingBasic, setSavingBasic] = useState(false)
  const [savingChunks, setSavingChunks] = useState(false)
  const [splitting, setSplitting] = useState(false)
  const [analyzing, setAnalyzing] = useState(false)
  const [analysisDrawer, setAnalysisDrawer] = useState(false)
  const [analysisData, setAnalysisData] = useState<Record<string, string> | null>(null)
  const [addModalOpen, setAddModalOpen] = useState(false)
  const [addRows, setAddRows] = useState<{ english: string; chinese: string }[]>([
    { english: "", chinese: "" },
  ])
  const [addingRows, setAddingRows] = useState(false)
  const [aiModalOpen, setAiModalOpen] = useState(false)
  const [aiTab, setAiTab] = useState<"text" | "file">("text")
  const [aiText, setAiText] = useState("")
  const [aiFile, setAiFile] = useState<UploadFile | null>(null)
  const [aiGenerating, setAiGenerating] = useState(false)

  const reorderTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const selectedIdRef = useRef<string | null>(null)
  selectedIdRef.current = selectedId

  useEffect(
    () => () => {
      if (reorderTimer.current) clearTimeout(reorderTimer.current)
    },
    [],
  )

  const selected = useMemo(
    () => sentences.find((s) => s.id === selectedId) ?? null,
    [sentences, selectedId],
  )

  const isBasicDirty = useMemo(() => {
    if (!selected) return false
    return editEnglish !== selected.english || editChinese !== selected.chinese
  }, [selected, editEnglish, editChinese])

  const isChunksDirty = useMemo(() => {
    if (!selected) return false
    return JSON.stringify(chunks) !== JSON.stringify(selected.chunks ?? [])
  }, [selected, chunks])

  const isDirty = isBasicDirty || isChunksDirty

  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 5 } }))

  const loadLesson = useCallback(async () => {
    setLoading(true)
    try {
      const [lessonRes, sentencesResult] = await Promise.all([
        fetch(`/api/admin/lessons/${lessonId}`),
        fetchAllSentences(lessonId),
      ])
      const lessonJson = await lessonRes.json()
      setLessonTitle(lessonJson.data?.title ?? "")
      setSentences(sentencesResult.rows)
      const incomplete = sentencesResult.rows.length < sentencesResult.total
      setReorderDisabled(incomplete)
      if (incomplete) {
        message.warning(
          `该课时共 ${sentencesResult.total} 句，只载入 ${sentencesResult.rows.length} 句，` +
            `已禁用拖拽排序以免顺序被写乱，请联系开发。`,
        )
      }
    } catch {
      message.error("加载失败")
    } finally {
      setLoading(false)
    }
  }, [lessonId, message])

  useEffect(() => {
    void loadLesson()
  }, [loadLesson])

  function applySelectSentence(s: Sentence) {
    selectedIdRef.current = s.id
    setSelectedId(s.id)
    setEditEnglish(s.english)
    setEditChinese(s.chinese)
    setChunks(s.chunks ?? [])
  }

  function selectSentence(s: Sentence) {
    if (s.id === selectedId) return
    if (isDirty) {
      modal.confirm({
        title: "有未保存的修改",
        content: "当前句子的文本或断句已修改但尚未保存，切换后这些修改将丢失，确定切换吗？",
        okText: "放弃修改并切换",
        okButtonProps: { danger: true },
        cancelText: "留在当前句",
        onOk: () => applySelectSentence(s),
      })
      return
    }
    applySelectSentence(s)
  }

  function handleBackToCourse() {
    if (isDirty) {
      modal.confirm({
        title: "有未保存的修改",
        content: "当前句子有尚未保存的更改，确定放弃修改并返回课程详情吗？",
        okText: "放弃修改并返回",
        okButtonProps: { danger: true },
        cancelText: "取消",
        onOk: () => router.push(`/admin/courses/${courseId}`),
      })
      return
    }
    router.push(`/admin/courses/${courseId}`)
  }

  async function saveBasicInfo() {
    if (!selectedId) return
    const targetId = selectedId
    setSavingBasic(true)
    try {
      const res = await fetch(`/api/admin/sentences/${targetId}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ english: editEnglish, chinese: editChinese }),
      })
      const json = await res.json().catch(() => ({}))
      if (!res.ok) {
        throw new Error(json?.error ?? "保存失败")
      }
      setSentences((prev) =>
        prev.map((s) =>
          s.id === targetId ? { ...s, english: editEnglish, chinese: editChinese } : s,
        ),
      )
      message.success("已保存")
    } catch (err) {
      message.error(err instanceof Error ? err.message : "保存失败")
    } finally {
      setSavingBasic(false)
    }
  }

  async function saveChunks() {
    if (!selectedId) return
    const targetId = selectedId
    setSavingChunks(true)
    try {
      const res = await fetch(`/api/admin/sentences/${targetId}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ chunks }),
      })
      const json = await res.json().catch(() => ({}))
      if (!res.ok) {
        throw new Error(json?.error ?? "保存断句失败")
      }
      setSentences((prev) => prev.map((s) => (s.id === targetId ? { ...s, chunks } : s)))
      message.success("断句已保存")
    } catch (err) {
      message.error(err instanceof Error ? err.message : "保存断句失败")
    } finally {
      setSavingChunks(false)
    }
  }

  async function handleSplit() {
    if (!selectedId) return
    const targetId = selectedId
    const nextEnglish = editEnglish
    const nextChinese = editChinese
    setSplitting(true)
    try {
      const saveRes = await fetch(`/api/admin/sentences/${targetId}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ english: nextEnglish, chinese: nextChinese }),
      })
      const saveJson = await saveRes.json().catch(() => ({}))
      if (!saveRes.ok) {
        throw new Error(saveJson?.error ?? "保存句子内容失败")
      }

      const res = await fetch(`/api/admin/sentences/${targetId}/split`, { method: "POST" })
      const json = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(json?.error ?? "AI 拆分失败")

      const newChunks = (json.data?.chunks ?? []) as Chunk[]
      // 同步写回 sentences 数组，防止切到别的句子再切回来时丢失刚生成的 AI 拆分结果
      setSentences((prev) =>
        prev.map((s) =>
          s.id === targetId
            ? { ...s, english: nextEnglish, chinese: nextChinese, chunks: newChunks }
            : s,
        ),
      )
      // 仅当用户当前仍停留在该句时更新右侧编辑器状态，避免异步覆盖已切换的新句
      if (selectedIdRef.current === targetId) {
        setChunks(newChunks)
      }
      message.success("AI 拆分完成")
    } catch (err) {
      message.error(err instanceof Error ? err.message : "AI 拆分失败")
    } finally {
      setSplitting(false)
    }
  }

  async function handleAnalyze(force = false) {
    if (!selectedId) return
    setAnalyzing(true)
    try {
      const url = `/api/admin/sentences/${selectedId}/analyze${force ? "?force=1" : ""}`
      const res = await fetch(url, { method: "POST" })
      const json = await res.json()
      if (!res.ok) throw new Error(json.error)
      setAnalysisData(json.data)
      setAnalysisDrawer(true)
      if (force) message.success("已重新生成")
    } catch (err) {
      message.error(err instanceof Error ? err.message : "分析失败")
    } finally {
      setAnalyzing(false)
    }
  }

  async function handleAiGenerate() {
    setAiGenerating(true)
    try {
      let res: Response
      if (aiTab === "file") {
        if (!aiFile?.originFileObj) {
          message.error("请先选择文件")
          return
        }
        const form = new FormData()
        form.append("file", aiFile.originFileObj)
        res = await fetch("/api/admin/ai/extract-sentences", { method: "POST", body: form })
      } else {
        if (!aiText.trim()) {
          message.error("请输入文本内容")
          return
        }
        res = await fetch("/api/admin/ai/extract-sentences", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ text: aiText }),
        })
      }
      const json = await res.json()
      if (!res.ok) throw new Error(json.error)
      const newRows: { english: string; chinese: string }[] = json.sentences ?? []
      if (newRows.length === 0) {
        message.warning("未提取到有效句子")
        return
      }
      setAddRows((prev) => {
        const existing = prev.filter((r) => r.english.trim())
        return [...existing, ...newRows]
      })
      setAiModalOpen(false)
      setAiText("")
      setAiFile(null)
      message.success(`AI 已生成 ${newRows.length} 条句子`)
    } catch (err) {
      message.error(err instanceof Error ? err.message : "AI 生成失败")
    } finally {
      setAiGenerating(false)
    }
  }

  function openAddModal() {
    setAddRows([{ english: "", chinese: "" }])
    setAddModalOpen(true)
  }

  async function batchAddSentences() {
    const valid = addRows.filter((r) => r.english.trim())
    if (valid.length === 0) {
      message.error("请至少输入一条英文句子")
      return
    }
    setAddingRows(true)
    // 取当前最大 sortOrder + 1，避免删除中间句子后 sentences.length 与既有 sortOrder 碰撞
    const baseSortOrder = Math.max(-1, ...sentences.map((s) => s.sortOrder ?? 0)) + 1
    try {
      const results: Sentence[] = []
      for (let i = 0; i < valid.length; i++) {
        const res = await fetch("/api/admin/sentences", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            lessonId,
            english: valid[i].english.trim(),
            chinese: valid[i].chinese.trim(),
            sortOrder: baseSortOrder + i,
          }),
        })
        const json = await res.json()
        if (!res.ok) throw new Error(json.error)
        results.push({ ...json.data, chunks: json.data.chunks ?? null })
      }
      setSentences((prev) => [...prev, ...results])
      setAddModalOpen(false)
      if (results.length > 0) applySelectSentence(results[results.length - 1])

      message.loading({ content: `正在 AI 拆分 ${results.length} 条句子…`, key: "batch-split" })
      const splitResults = await Promise.allSettled(
        results.map(async (s) => {
          const r = await fetch(`/api/admin/sentences/${s.id}/split`, { method: "POST" })
          if (!r.ok) throw new Error("split failed")
          const j = await r.json()
          return { id: s.id, chunks: (j.data?.chunks ?? null) as Chunk[] | null }
        }),
      )

      const splitMap = new Map<string, Chunk[]>()
      for (const sr of splitResults) {
        if (sr.status === "fulfilled" && sr.value.chunks) {
          splitMap.set(sr.value.id, sr.value.chunks)
        }
      }

      setSentences((prev) =>
        prev.map((s) => {
          const c = splitMap.get(s.id)
          return c ? { ...s, chunks: c } : s
        }),
      )

      // 用 selectedIdRef 检查用户此刻选中的句子是否属于刚刚完成拆分的目标句，防止异步竞态覆盖
      const activeSelectedId = selectedIdRef.current
      if (activeSelectedId && splitMap.has(activeSelectedId)) {
        setChunks(splitMap.get(activeSelectedId)!)
      }

      const failCount = results.length - splitMap.size
      if (failCount > 0) {
        message.warning({
          content: `已添加 ${results.length} 条句子，其中 ${failCount} 条 AI 拆分失败可手动重试`,
          key: "batch-split",
        })
      } else {
        message.success({
          content: `已添加 ${results.length} 条句子并完成 AI 拆分`,
          key: "batch-split",
        })
      }
    } catch (err) {
      message.error(err instanceof Error ? err.message : "添加失败")
    } finally {
      setAddingRows(false)
    }
  }

  async function deleteSentence(sid: string) {
    try {
      const res = await fetch(`/api/admin/sentences/${sid}`, { method: "DELETE" })
      const json = await res.json().catch(() => ({}))
      if (!res.ok) {
        throw new Error(json?.error ?? "删除失败")
      }
      setSentences((prev) => prev.filter((s) => s.id !== sid))
      if (selectedId === sid) {
        selectedIdRef.current = null
        setSelectedId(null)
        setEditEnglish("")
        setEditChinese("")
        setChunks([])
      }
      message.success("已移入回收站")
    } catch (err) {
      message.error(err instanceof Error ? err.message : "删除失败")
    }
  }

  function handleDragEnd(event: DragEndEvent) {
    const { active, over } = event
    if (!over || active.id === over.id) return

    const oldIndex = sentences.findIndex((s) => s.id === active.id)
    const newIndex = sentences.findIndex((s) => s.id === over.id)
    if (oldIndex < 0 || newIndex < 0) return

    const next = arrayMove(sentences, oldIndex, newIndex).map((s, idx) => ({
      ...s,
      sortOrder: idx,
    }))
    setSentences(next)

    if (reorderTimer.current) clearTimeout(reorderTimer.current)
    reorderTimer.current = setTimeout(async () => {
      try {
        const res = await fetch(`/api/admin/lessons/${lessonId}/sentences/reorder`, {
          method: "PUT",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ orderedIds: next.map((s) => s.id) }),
        })
        const json = await res.json().catch(() => ({}))
        if (!res.ok) {
          throw new Error(json?.error ?? "保存排序失败")
        }
      } catch (err) {
        message.error(err instanceof Error ? err.message : "保存排序失败，正在重新同步顺序")
        void loadLesson()
      }
    }, 800)
  }

  function handleChunkDragEnd(event: DragEndEvent) {
    const { active, over } = event
    if (!over || active.id === over.id) return
    setChunks((prev) => {
      const oldIndex = prev.findIndex((c) => c.order === Number(active.id))
      const newIndex = prev.findIndex((c) => c.order === Number(over.id))
      return arrayMove(prev, oldIndex, newIndex).map((c, i) => ({ ...c, order: i + 1 }))
    })
  }

  function updateChunk(order: number, field: "text" | "chinese", value: string) {
    setChunks((prev) => prev.map((c) => (c.order === order ? { ...c, [field]: value } : c)))
  }

  function deleteChunk(order: number) {
    setChunks((prev) =>
      prev.filter((c) => c.order !== order).map((c, i) => ({ ...c, order: i + 1 })),
    )
  }

  function addChunk() {
    setChunks((prev) => [...prev, { order: prev.length + 1, text: "", chinese: "" }])
  }

  if (loading) {
    return (
      <div style={{ textAlign: "center", padding: 80 }}>
        <Spin size="large" />
      </div>
    )
  }

  return (
    <div style={{ padding: isMobile ? 12 : 24 }}>
      <Space style={{ marginBottom: 16 }} wrap>
        <Button
          icon={<ArrowLeftOutlined />}
          type="link"
          onClick={handleBackToCourse}
          style={{ paddingLeft: 0 }}
        >
          返回课程详情
        </Button>
        <Text type="secondary">/ {lessonTitle}</Text>
        {isDirty && <Tag color="warning">当前句子有未保存的修改</Tag>}
      </Space>

      <Row
        gutter={[16, 16]}
        style={isMobile ? undefined : { height: "calc(100vh - 140px)" }}
      >
        {/* 左侧：句子列表 */}
        <Col
          xs={24}
          lg={10}
          style={
            isMobile
              ? undefined
              : { height: "100%", display: "flex", flexDirection: "column" }
          }
        >
          <Card
            title={`句子列表（${sentences.length} 条）`}
            extra={
              <Button
                type="primary"
                size="small"
                icon={<PlusOutlined />}
                onClick={openAddModal}
              >
                添加句子
              </Button>
            }
            style={
              isMobile
                ? undefined
                : { flex: 1, overflow: "hidden", display: "flex", flexDirection: "column" }
            }
            styles={{
              body: isMobile
                ? { maxHeight: "48vh", overflowY: "auto", padding: "8px 0" }
                : { flex: 1, overflow: "auto", padding: "8px 0" },
            }}
          >
            {sentences.length === 0 ? (
              <Empty description="暂无句子，点击右上角添加" image={Empty.PRESENTED_IMAGE_SIMPLE} />
            ) : (
              <DndContext
                sensors={reorderDisabled ? [] : sensors}
                collisionDetection={closestCenter}
                onDragEnd={handleDragEnd}
              >
                <SortableContext
                  items={sentences.map((s) => s.id)}
                  strategy={verticalListSortingStrategy}
                >
                  {sentences.map((s) => (
                    <SortableItem key={s.id} id={s.id}>
                      {({ dragHandle }) => (
                        <div
                          onClick={() => selectSentence(s)}
                          style={{
                            display: "flex",
                            alignItems: "center",
                            padding: "8px 12px",
                            cursor: "pointer",
                            background:
                              selectedId === s.id ? "rgba(99, 102, 241, 0.15)" : "transparent",
                            borderLeft:
                              selectedId === s.id
                                ? "3px solid #6366f1"
                                : "3px solid transparent",
                          }}
                        >
                          {dragHandle}
                          <div style={{ flex: 1, minWidth: 0 }}>
                            <Text ellipsis style={{ display: "block", fontSize: 13 }}>
                              {s.english || <Text type="secondary">（空句子）</Text>}
                            </Text>
                            <Text
                              type="secondary"
                              ellipsis
                              style={{ display: "block", fontSize: 12 }}
                            >
                              {s.chinese}
                            </Text>
                          </div>
                          {s.chunks && s.chunks.length > 0 && (
                            <Tag color="blue" style={{ marginLeft: 4, fontSize: 10 }}>
                              {s.chunks.length}段
                            </Tag>
                          )}
                          <Popconfirm
                            title="将此句子移入回收站？"
                            onConfirm={(e) => {
                              e?.stopPropagation()
                              void deleteSentence(s.id)
                            }}
                            onCancel={(e) => e?.stopPropagation()}
                          >
                            <Button
                              size="small"
                              type="text"
                              danger
                              icon={<DeleteOutlined />}
                              onClick={(e) => e.stopPropagation()}
                            />
                          </Popconfirm>
                        </div>
                      )}
                    </SortableItem>
                  ))}
                </SortableContext>
              </DndContext>
            )}
          </Card>
        </Col>

        {/* 右侧：编辑面板 */}
        <Col
          xs={24}
          lg={14}
          style={
            isMobile
              ? undefined
              : { height: "100%", display: "flex", flexDirection: "column" }
          }
        >
          {!selected ? (
            <Card style={isMobile ? undefined : { flex: 1 }}>
              <Empty description="请在左侧选择一个句子" />
            </Card>
          ) : (
            <Card
              style={
                isMobile
                  ? undefined
                  : { flex: 1, overflow: "hidden", display: "flex", flexDirection: "column" }
              }
              styles={{ body: isMobile ? undefined : { flex: 1, overflow: "auto" } }}
              title={<Text strong>编辑句子</Text>}
              extra={
                <Space wrap>
                  <Button
                    icon={<BulbOutlined />}
                    loading={analyzing}
                    onClick={() => handleAnalyze()}
                    size="small"
                  >
                    句子分析
                  </Button>
                  <Button
                    icon={<ScissorOutlined />}
                    loading={splitting}
                    onClick={handleSplit}
                    size="small"
                    type="primary"
                  >
                    AI 拆分
                  </Button>
                </Space>
              }
            >
              <Space direction="vertical" style={{ width: "100%" }} size="middle">
                <div>
                  <Text strong style={{ fontSize: 12 }}>
                    英文句子
                  </Text>
                  <Input.TextArea
                    rows={2}
                    value={editEnglish}
                    onChange={(e) => setEditEnglish(e.target.value)}
                    style={{ marginTop: 4 }}
                  />
                </div>
                <div>
                  <Text strong style={{ fontSize: 12 }}>
                    中文翻译
                  </Text>
                  <Input
                    value={editChinese}
                    onChange={(e) => setEditChinese(e.target.value)}
                    style={{ marginTop: 4 }}
                  />
                </div>
                <Space>
                  <Button
                    type={isBasicDirty ? "primary" : "default"}
                    icon={<SaveOutlined />}
                    onClick={saveBasicInfo}
                    loading={savingBasic}
                    size="small"
                  >
                    保存句子内容
                  </Button>
                  {isBasicDirty && (
                    <Text type="warning" style={{ fontSize: 12 }}>
                      内容已修改，请记得保存
                    </Text>
                  )}
                </Space>

                <Divider style={{ margin: "4px 0" }}>
                  <Text type="secondary" style={{ fontSize: 12 }}>
                    断句列表（可拖拽排序）
                  </Text>
                </Divider>

                {chunks.length === 0 ? (
                  <Text type="secondary" style={{ fontSize: 12 }}>
                    暂无断句，点击「AI 拆分」自动生成，或手动添加
                  </Text>
                ) : (
                  <DndContext
                    sensors={sensors}
                    collisionDetection={closestCenter}
                    onDragEnd={handleChunkDragEnd}
                  >
                    <SortableContext
                      items={chunks.map((c) => String(c.order))}
                      strategy={verticalListSortingStrategy}
                    >
                      {chunks.map((chunk) => (
                        <SortableItem key={String(chunk.order)} id={String(chunk.order)}>
                          {({ dragHandle }) => (
                            <div
                              style={{
                                display: "flex",
                                gap: 8,
                                alignItems: "flex-start",
                                marginBottom: 8,
                              }}
                            >
                              {dragHandle}
                              <Tag style={{ minWidth: 24, textAlign: "center", flexShrink: 0 }}>
                                {chunk.order}
                              </Tag>
                              <div style={{ flex: 1, minWidth: 0 }}>
                                <Input
                                  size="small"
                                  value={chunk.text}
                                  onChange={(e) => updateChunk(chunk.order, "text", e.target.value)}
                                  placeholder="短语英文"
                                  style={{ marginBottom: 4 }}
                                />
                                <Input
                                  size="small"
                                  value={chunk.chinese}
                                  onChange={(e) =>
                                    updateChunk(chunk.order, "chinese", e.target.value)
                                  }
                                  placeholder="短语中文"
                                />
                              </div>
                              <Button
                                size="small"
                                type="text"
                                danger
                                icon={<DeleteOutlined />}
                                onClick={() => deleteChunk(chunk.order)}
                              />
                            </div>
                          )}
                        </SortableItem>
                      ))}
                    </SortableContext>
                  </DndContext>
                )}

                <Space wrap>
                  <Button size="small" icon={<PlusOutlined />} onClick={addChunk}>
                    添加短句
                  </Button>
                  <Button
                    size="small"
                    type="primary"
                    icon={<SaveOutlined />}
                    onClick={saveChunks}
                    loading={savingChunks}
                  >
                    保存断句
                  </Button>
                  {isChunksDirty && (
                    <Text type="warning" style={{ fontSize: 12 }}>
                      断句有未保存的改动
                    </Text>
                  )}
                </Space>
              </Space>
            </Card>
          )}
        </Col>
      </Row>

      {/* 批量添加句子 Modal */}
      <Modal
        title="批量添加句子"
        open={addModalOpen}
        onCancel={() => setAddModalOpen(false)}
        onOk={batchAddSentences}
        okText={`添加 ${addRows.filter((r) => r.english.trim()).length} 条`}
        okButtonProps={{
          loading: addingRows,
          disabled: addRows.filter((r) => r.english.trim()).length === 0,
        }}
        width={700}
        destroyOnHidden
      >
        <div
          style={{
            display: "flex",
            gap: 8,
            padding: "0 0 6px",
            borderBottom: "1px solid var(--ant-color-border)",
            marginBottom: 8,
          }}
        >
          <div
            style={{
              width: 28,
              flexShrink: 0,
              fontSize: 12,
              color: "var(--ant-color-text-secondary)",
              textAlign: "center",
            }}
          >
            #
          </div>
          <div style={{ flex: 2, fontSize: 12, color: "var(--ant-color-text-secondary)" }}>
            英文句子 *
          </div>
          <div style={{ flex: 1, fontSize: 12, color: "var(--ant-color-text-secondary)" }}>
            中文翻译（可选）
          </div>
          <div style={{ width: 32, flexShrink: 0 }} />
        </div>
        <div style={{ maxHeight: 400, overflowY: "auto" }}>
          {addRows.map((row, idx) => (
            <div
              key={idx}
              style={{ display: "flex", gap: 8, marginBottom: 8, alignItems: "flex-start" }}
            >
              <div
                style={{
                  width: 28,
                  flexShrink: 0,
                  paddingTop: 6,
                  fontSize: 12,
                  color: "var(--ant-color-text-secondary)",
                  textAlign: "center",
                }}
              >
                {idx + 1}
              </div>
              <Input.TextArea
                style={{ flex: 2 }}
                rows={2}
                placeholder="请输入英文句子"
                value={row.english}
                onChange={(e) =>
                  setAddRows((prev) =>
                    prev.map((r, i) => (i === idx ? { ...r, english: e.target.value } : r)),
                  )
                }
              />
              <Input
                style={{ flex: 1, marginTop: 2 }}
                placeholder="中文翻译"
                value={row.chinese}
                onChange={(e) =>
                  setAddRows((prev) =>
                    prev.map((r, i) => (i === idx ? { ...r, chinese: e.target.value } : r)),
                  )
                }
              />
              <Button
                size="small"
                type="text"
                danger
                icon={<DeleteOutlined />}
                style={{ marginTop: 4, flexShrink: 0 }}
                disabled={addRows.length === 1}
                onClick={() => setAddRows((prev) => prev.filter((_, i) => i !== idx))}
              />
            </div>
          ))}
        </div>
        <Space style={{ marginTop: 8, width: "100%" }}>
          <Button
            icon={<PlusOutlined />}
            onClick={() => setAddRows((prev) => [...prev, { english: "", chinese: "" }])}
          >
            添加一行
          </Button>
          <Button
            type="dashed"
            onClick={() => {
              setAiTab("text")
              setAiModalOpen(true)
            }}
          >
            一键 AI 生成
          </Button>
        </Space>
      </Modal>

      {/* AI 智能生成 Modal */}
      <Modal
        title="AI 智能生成句子"
        open={aiModalOpen}
        onCancel={() => {
          setAiModalOpen(false)
          setAiFile(null)
        }}
        footer={null}
        width={600}
        destroyOnHidden
      >
        <Tabs
          activeKey={aiTab}
          onChange={(k) => setAiTab(k as "text" | "file")}
          items={[
            {
              key: "text",
              label: "粘贴文本",
              children: (
                <Space direction="vertical" style={{ width: "100%" }}>
                  <Input.TextArea
                    rows={12}
                    maxLength={2000}
                    showCount
                    placeholder="粘贴英文教材、文章或对话文本，AI 将自动提取句子并生成中文翻译…"
                    value={aiText}
                    onChange={(e) => setAiText(e.target.value)}
                    style={{ resize: "none" }}
                  />
                  <Button
                    type="primary"
                    block
                    loading={aiGenerating}
                    disabled={!aiText.trim()}
                    onClick={handleAiGenerate}
                  >
                    AI 生成句子
                  </Button>
                </Space>
              ),
            },
            {
              key: "file",
              label: "上传文件",
              children: (
                <Space direction="vertical" style={{ width: "100%" }}>
                  <Upload.Dragger
                    accept=".pdf,.docx,.doc,.txt"
                    maxCount={1}
                    beforeUpload={() => false}
                    fileList={aiFile ? [aiFile] : []}
                    onChange={({ fileList }) => setAiFile(fileList[fileList.length - 1] ?? null)}
                    style={{ padding: "24px 0" }}
                  >
                    <p className="ant-upload-drag-icon">
                      <InboxOutlined style={{ fontSize: 40, color: "#6366f1" }} />
                    </p>
                    <p style={{ fontSize: 14, marginTop: 8 }}>点击或拖拽文件到此处上传</p>
                    <p style={{ fontSize: 12, color: "#999", marginTop: 4 }}>
                      支持 PDF、Word（.docx/.doc）、TXT，单文件不超过 10MB
                    </p>
                  </Upload.Dragger>
                  <Button
                    type="primary"
                    block
                    loading={aiGenerating}
                    disabled={!aiFile}
                    onClick={handleAiGenerate}
                  >
                    AI 生成句子
                  </Button>
                </Space>
              ),
            },
          ]}
        />
      </Modal>

      {/* 句子成分分析 Drawer */}
      <Drawer
        title={
          <Text ellipsis style={{ display: "block", maxWidth: "calc(100vw - 180px)" }}>
            句子分析：{selected?.english ?? ""}
          </Text>
        }
        open={analysisDrawer}
        onClose={() => setAnalysisDrawer(false)}
        width="min(520px, 100vw)"
        extra={
          <Button size="small" loading={analyzing} onClick={() => handleAnalyze(true)}>
            重新生成
          </Button>
        }
      >
        {analyzing && <Spin />}
        {analysisData && (
          <Space direction="vertical" style={{ width: "100%" }} size="large">
            {[
              ["中文解释", "chineseExplanation"],
              ["语法分析", "grammarAnalysis"],
              ["单词注解", "wordAnnotations"],
              ["文化背景", "cultureNotes"],
              ["使用场景", "usageScenarios"],
              ["相关例句", "relatedExamples"],
            ].map(([label, key]) => (
              <div key={key}>
                <Title level={5} style={{ marginBottom: 4 }}>
                  {label}
                </Title>
                <Text style={{ whiteSpace: "pre-wrap", fontSize: 13 }}>{analysisData[key]}</Text>
              </div>
            ))}
          </Space>
        )}
      </Drawer>
    </div>
  )
}
