import * as crud from "../../shared/crud";
import type { Row } from "../../shared/crud";
import { assetsTable, assetAllocationsTable, assetItemsTable, assetValueHistoryTable } from "./assets.model";

// No HTTP types here: services know nothing about requests/responses.
// All queries are scoped by userId.

export function listAssetAllocations(userId: string): Promise<Row[]> {
  return crud.list(assetAllocationsTable, userId);
}

export function getByIdAssetAllocations(userId: string, id: number): Promise<Row | null> {
  return crud.getById(assetAllocationsTable, userId, id);
}

export function createAssetAllocations(userId: string, data: Record<string, unknown>): Promise<Row | null> {
  return crud.create(assetAllocationsTable, userId, data);
}

export function updateAssetAllocations(userId: string, id: number, data: Record<string, unknown>): Promise<Row | null> {
  return crud.update(assetAllocationsTable, userId, id, data);
}

export function removeAssetAllocations(userId: string, id: number): Promise<void> {
  return crud.remove(assetAllocationsTable, userId, id);
}

export function listAssetItems(userId: string): Promise<Row[]> {
  return crud.list(assetItemsTable, userId);
}

export function getByIdAssetItems(userId: string, id: number): Promise<Row | null> {
  return crud.getById(assetItemsTable, userId, id);
}

export function createAssetItems(userId: string, data: Record<string, unknown>): Promise<Row | null> {
  return crud.create(assetItemsTable, userId, data);
}

export function updateAssetItems(userId: string, id: number, data: Record<string, unknown>): Promise<Row | null> {
  return crud.update(assetItemsTable, userId, id, data);
}

export function removeAssetItems(userId: string, id: number): Promise<void> {
  return crud.remove(assetItemsTable, userId, id);
}

export function listAssetValueHistory(userId: string): Promise<Row[]> {
  return crud.list(assetValueHistoryTable, userId);
}

export function getByIdAssetValueHistory(userId: string, id: number): Promise<Row | null> {
  return crud.getById(assetValueHistoryTable, userId, id);
}

export function createAssetValueHistory(userId: string, data: Record<string, unknown>): Promise<Row | null> {
  return crud.create(assetValueHistoryTable, userId, data);
}

export function updateAssetValueHistory(userId: string, id: number, data: Record<string, unknown>): Promise<Row | null> {
  return crud.update(assetValueHistoryTable, userId, id, data);
}

export function removeAssetValueHistory(userId: string, id: number): Promise<void> {
  return crud.remove(assetValueHistoryTable, userId, id);
}

export function list(userId: string): Promise<Row[]> {
  return crud.list(assetsTable, userId);
}

export function getById(userId: string, id: number): Promise<Row | null> {
  return crud.getById(assetsTable, userId, id);
}

export function create(userId: string, data: Record<string, unknown>): Promise<Row | null> {
  return crud.create(assetsTable, userId, data);
}

export function update(userId: string, id: number, data: Record<string, unknown>): Promise<Row | null> {
  return crud.update(assetsTable, userId, id, data);
}

export function remove(userId: string, id: number): Promise<void> {
  return crud.remove(assetsTable, userId, id);
}
