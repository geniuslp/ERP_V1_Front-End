import React from 'react'
import { Checkbox, Form, Select, Space } from 'antd'

// Picking "ทั้งหมด" puts every warehouse of the list into the value; it is not stored itself, so a warehouse created
// later has to be added by hand.
const ALL = '__ALL__'

// The warehouses a user is stationed at: picked = sees only those, none = sees every warehouse. Plus, for the Supply
// Chain department, the "Supply Chain Project" tick: only the projects listing the user. Neither one is a role.
const UserWarehouseField: React.FC<{ options: { value: string; label: string }[] }> = ({ options }) => {
  const form = Form.useFormInstance()
  const deptCode = Form.useWatch('deptCode', form)
  const ticked = Form.useWatch('isScProject', { form, preserve: true })
  return (
  <>
  <Form.Item
    name="isScProject"
    valuePropName="checked"
    initialValue={false}
    hidden={deptCode !== 'SC' && !ticked}
    extra="เห็นเฉพาะโครงการที่มีชื่อเป็นผู้รับผิดชอบหรือผู้เกี่ยวข้องใน Master โครงการ ไม่ติ๊ก = เห็นทุกโครงการ"
  >
    <Checkbox>Supply Chain Project</Checkbox>
  </Form.Item>
  {/* Supply Chain only: which tabs of the Reference panels (Memo Reference on PR, PR Order on PO) this user sees. */}
  {deptCode === 'SC' && (
    <Form.Item label="Reference Memo → PR / PR → PO" extra="เลือกว่าผู้ใช้นี้เห็นแท็บไหนในแถบ Reference (ไม่ติ๊กทั้งสองช่อง = ไม่เห็นแถบ Reference)">
      <Space size={24}>
        <Form.Item name="refSeeProject" valuePropName="checked" initialValue noStyle>
          <Checkbox>Project</Checkbox>
        </Form.Item>
        <Form.Item name="refSeeProduction" valuePropName="checked" initialValue noStyle>
          <Checkbox>Production</Checkbox>
        </Form.Item>
      </Space>
    </Form.Item>
  )}
  <Form.Item
    label="คลังที่ประจำ"
    name="warehouseCodes"
    initialValue={[]}
    getValueFromEvent={(codes: string[]) => (codes.includes(ALL) ? options.map((o) => o.value) : codes)}
    extra="เลือกไว้ = เห็นเฉพาะคลังที่เลือก ไม่เลือก = เห็นทุกคลัง (Board, Finance และ Admin Center เห็นทุกคลังเสมอ)"
  >
    <Select
      mode="multiple"
      allowClear
      options={options.length > 0 ? [{ value: ALL, label: 'ทั้งหมด' }, ...options] : options}
      optionFilterProp="label"
      placeholder="เลือกคลัง"
    />
  </Form.Item>
  </>
  )
}

export default UserWarehouseField
