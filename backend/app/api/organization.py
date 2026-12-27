import uuid

from fastapi import APIRouter

from app.api.deps import AdminOnly, ScopeDep
from app.schemas.auth import OrganizationOut, OrganizationUpdate, UserCreate, UserOut, UserUpdate
from app.services.auth import OrganizationService

router = APIRouter(tags=["organization"])


@router.get("/organization", response_model=OrganizationOut)
async def get_organization(scope: ScopeDep):
    return scope.organization


@router.patch("/organization", response_model=OrganizationOut, dependencies=[AdminOnly])
async def update_organization(data: OrganizationUpdate, scope: ScopeDep):
    return await OrganizationService(scope).update(data)


# Everyone can see who is on the team (disputes are assigned to people); only admins can change it.
@router.get("/users", response_model=list[UserOut])
async def list_users(scope: ScopeDep):
    return await OrganizationService(scope).list_users()


@router.post("/users", response_model=UserOut, status_code=201, dependencies=[AdminOnly])
async def create_user(data: UserCreate, scope: ScopeDep):
    return await OrganizationService(scope).create_user(data)


@router.patch("/users/{user_id}", response_model=UserOut, dependencies=[AdminOnly])
async def update_user(user_id: uuid.UUID, data: UserUpdate, scope: ScopeDep):
    return await OrganizationService(scope).update_user(user_id, data)
