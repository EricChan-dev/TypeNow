"use client"

import { Edit, useForm } from "@refinedev/antd"
import { Col, Form, Input, InputNumber, Row, Select } from "antd"

export default function SentenceEdit() {
  const { formProps, saveButtonProps, form } = useForm()

  return (
    <Edit saveButtonProps={saveButtonProps}>
      <Form {...formProps} form={form} layout="vertical">
        <Form.Item
          name="english"
          label="英文"
          rules={[{ required: true, message: "请输入英文句子" }]}
        >
          <Input.TextArea rows={2} />
        </Form.Item>
        <Form.Item
          name="chinese"
          label="中文"
          rules={[{ required: true, message: "请输入中文释义" }]}
        >
          <Input.TextArea rows={2} />
        </Form.Item>

        <Row gutter={16}>
          <Col xs={24} sm={6}>
            <Form.Item name="category" label="分类（可选）">
              <Select
                allowClear
                placeholder="无分类（课程内句子可留空）"
                options={[
                  { label: "日常对话", value: "daily" },
                  { label: "出行旅游", value: "travel" },
                  { label: "职场英语", value: "workplace" },
                  { label: "社交媒体", value: "social" },
                  { label: "影视台词", value: "movies" },
                  { label: "考试必备", value: "exam" },
                ]}
              />
            </Form.Item>
          </Col>
          <Col xs={24} sm={6}>
            <Form.Item name="difficulty" label="难度">
              <Select
                options={[
                  { label: "简单", value: 1 },
                  { label: "中等", value: 2 },
                  { label: "较难", value: 3 },
                ]}
              />
            </Form.Item>
          </Col>
          <Col xs={24} sm={6}>
            <Form.Item name="sortOrder" label="课内序号">
              <InputNumber min={0} style={{ width: "100%" }} />
            </Form.Item>
          </Col>
          <Col xs={24} sm={6}>
            <Form.Item name="wordsCount" label="词数">
              <InputNumber min={1} style={{ width: "100%" }} />
            </Form.Item>
          </Col>
        </Row>
      </Form>
    </Edit>
  )
}
