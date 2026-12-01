from typing import Literal

from pydantic import BaseModel, Field

from app.services.money import Amount


class CategoryBase(BaseModel):
    name: str = Field(min_length=1, max_length=60)
    icon: str | None = Field(default=None, max_length=40)
    color: str | None = Field(default=None, max_length=24)
    type: Literal["expense", "income"] = "expense"
    monthly_budget: Amount | None = None
    budget_rollover: bool = False
    parent_id: int | None = None


class CategoryCreate(CategoryBase):
    pass


class CategoryUpdate(BaseModel):
    name: str | None = Field(default=None, min_length=1, max_length=60)
    icon: str | None = Field(default=None, max_length=40)
    color: str | None = Field(default=None, max_length=24)
    type: Literal["expense", "income"] | None = None
    monthly_budget: Amount | None = None
    budget_rollover: bool | None = None
    parent_id: int | None = None


class CategoryOut(CategoryBase):
    id: int

    model_config = {"from_attributes": True}
